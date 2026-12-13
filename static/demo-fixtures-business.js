// Local, fictional bookings, reviews and platform bills. Nothing is sent outside the demo.
window.UrvoicDemo.register('business', ({ method, path, query, body, state, now, today, fail }) => {
    const society = 'Maple Grove Society';
    const dateAfter = days => new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    const past = days => new Date(Date.parse(now) - days * 86400000).toISOString();
    const booking = (id, title, description, flat_number, resident_name, status, days, fields = {}) => ({
        id, title, description, flat_number, resident_name, status, society_name: society,
        scheduled_date: null, scheduled_time: null, created_by_id: 901, resident_phone: null,
        created_at: past(days), ...fields,
    });
    const review = (id, reviewer_name, rating, review_text, days, business_comment = null) => ({
        id, reviewer_name, rating, review_text, business_id: 904, created_by_id: 901,
        target_name: 'Demo Business', photo_url: null, business_comment, created_at: past(days),
    });
    const bill = (id, description, amount, status, due_date, fields = {}) => ({
        id, description, amount, status, due_date, recipient_type: 'business', society,
        payer_name: 'Demo Business', payee_name: 'Urvoic', business_name: null, paid_date: null, method: null,
        online_available: status === 'pending', ...fields,
    });
    const demo = state.businessOps ??= {
        bookings: [
            booking(9401, 'Kitchen tap repair', 'The tap keeps dripping after it is closed.', 'A-101', 'Aarav Shah', 'pending', 0),
            booking(9402, 'Low water pressure', 'Check the cold-water line in the guest bathroom.', 'B-204', 'Riya Patel', 'pending', 0),
            booking(9403, 'Replace shower mixer', 'New mixer is ready at the flat.', 'C-302', 'Neel Rao', 'in_progress', 1,
                { scheduled_date: today, scheduled_time: '16:30' }),
            booking(9404, 'Inspect balcony drain', 'Drain takes several minutes to clear.', 'A-101', 'Meera Shah', 'in_progress', 2,
                { scheduled_date: dateAfter(1), scheduled_time: '11:00' }),
            booking(9405, 'Fix sink outlet', 'Check the outlet seal beneath the basin.', 'B-204', 'Riya Patel', 'completed', 3,
                { scheduled_date: dateAfter(-2), scheduled_time: '10:30' }),
        ],
        reviews: [
            review(9451, 'Riya Patel', 5, 'Arrived on time and explained the repair before starting.', 2),
            review(9452, 'Meera Shah', 4, 'Good work. Thanks for leaving the kitchen tidy.', 6, 'Thanks for the feedback!'),
            review(9453, 'Neel Rao', 5, 'The water pressure is back to normal.', 9),
        ],
        bills: [
            bill(9481, 'Sample platform membership', 1499, 'pending', dateAfter(7)),
            bill(9482, 'Previous platform membership', 1499, 'paid', dateAfter(-19), { paid_date: past(20), method: 'bank_transfer' }),
        ],
        activities: [
            { id: 9491, action: 'Booking', description: 'New booking: Kitchen tap repair', user_name: 'Demo Business', user_type: 'business', created_at: now },
            { id: 9492, action: 'Booking', description: 'Service completed: Fix sink outlet', user_name: 'Demo Business', user_type: 'business', created_at: past(2) },
        ],
        nextActivity: 9500,
        orders: {},
    };
    const addActivity = (action, description) => demo.activities.unshift({
        id: demo.nextActivity++, action, description, user_name: 'Demo Business', user_type: 'business', created_at: now,
    });
    if (method === 'GET' && path === '/api/business/bookings') return { success: true, bookings: demo.bookings };
    if (method === 'GET' && path === '/api/business/stats') return {
        success: true, total_bookings: demo.bookings.length, earnings: 4800,
        pending_requests: demo.bookings.filter(row => row.status === 'pending').length,
        avg_rating: Number((demo.reviews.reduce((sum, row) => sum + row.rating, 0) / demo.reviews.length).toFixed(1)),
    };
    if (method === 'GET' && path === '/api/activity-logs') {
        const limit = Math.max(1, Math.min(parseInt(query.get('limit'), 10) || 20, 100));
        const filter = query.get('context')?.toLowerCase();
        const activities = demo.activities.filter(row => !filter || row.action.toLowerCase().startsWith(filter)).slice(0, limit);
        return { success: true, activities, logs: activities };
    }
    const decision = /^\/api\/maintenance-requests\/(\d+)\/(approve|deny|complete)$/.exec(path);
    if (method === 'POST' && decision) {
        const index = demo.bookings.findIndex(row => row.id === Number(decision[1]));
        if (index < 0) return fail('Request not found', 404);
        const row = demo.bookings[index];
        if (decision[2] === 'approve') {
            if (row.status !== 'pending') return fail('Booking is no longer pending', 409);
            const { scheduled_date, scheduled_time } = body || {};
            if (typeof scheduled_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date)
                || scheduled_date < today || !Number.isFinite(Date.parse(scheduled_date))
                || new Date(scheduled_date).toISOString().slice(0, 10) !== scheduled_date
                || !/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduled_time)) return fail('Choose a current or future date and a time');
            Object.assign(row, { status: 'in_progress', scheduled_date, scheduled_time });
            addActivity('Booking', 'Service scheduled: ' + row.title);
            return { success: true, message: 'Request approved and scheduled successfully' };
        }
        if (decision[2] === 'deny') {
            demo.bookings.splice(index, 1);
            addActivity('Booking', 'Booking returned for reassignment: ' + row.title);
            return { success: true, message: 'Request denied' };
        }
        if (!['in_progress', 'approved', 'completed'].includes(row.status)) return fail('Only an accepted booking can be completed', 409);
        if (row.status !== 'completed') addActivity('Booking', 'Service completed: ' + row.title);
        row.status = 'completed';
        return { success: true, message: 'Request marked as completed' };
    }
    if (method === 'GET' && path === '/api/reviews') return { success: true, reviews: demo.reviews };
    const comment = /^\/api\/reviews\/(\d+)\/comment$/.exec(path);
    if (method === 'POST' && comment) {
        const row = demo.reviews.find(item => item.id === Number(comment[1]));
        if (!row) return fail('Review not found', 404);
        if (typeof body?.comment !== 'string' || !body.comment.trim() || body.comment.length > 2000) return fail('Enter a reply up to 2,000 characters');
        row.business_comment = body.comment.trim();
        addActivity('Review', 'Replied to a resident review');
        return { success: true, message: 'Comment added successfully' };
    }
    if (method === 'GET' && path === '/api/platform-bills') return { success: true, bills: demo.bills };
    const payment = /^\/api\/payments\/(\d+)\/(pay|verify)$/.exec(path);
    if (method === 'POST' && payment) {
        const row = demo.bills.find(item => item.id === Number(payment[1]));
        if (!row) return fail('Platform bill not found', 404);
        if (row.status === 'paid' || !row.online_available) return fail('This bill is not awaiting payment', 409);
        if (payment[2] === 'pay') {
            const order_id = demo.orders[row.id] ??= 'demo_order_' + row.id;
            return { success: true, key: 'rzp_test_demo', amount: Math.round(row.amount * 100), currency: 'INR', order_id };
        }
        if (!demo.orders[row.id] || body?.razorpay_order_id !== demo.orders[row.id]
            || body.razorpay_payment_id !== 'demo_payment' || body.razorpay_signature !== 'demo_signature') {
            return fail('Demo checkout could not be verified');
        }
        Object.assign(row, { status: 'paid', method: 'razorpay', paid_date: now, online_available: false });
        delete demo.orders[row.id];
        addActivity('Payment', 'Sample platform bill marked paid');
        return { success: true, message: 'Demo payment confirmed' };
    }
});
