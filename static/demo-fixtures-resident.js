/* Resident sandbox APIs. All records exist only in the current demo page. */
(() => {
    'use strict';
    const ok = (data = {}) => ({success: true, ...data});
    const text = value => typeof value === 'string' ? value.trim() : '';
    const dateAt = (today, days) => new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    const image = value => typeof value === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value) && value.length <= 8000000 ? value : null;
    function seed(today, now) {
        const providers = [
            {id: 51, business_name: 'Demo Brightline Electrical', full_name: 'Avery (sample)', business_category: 'Electrician', average_rating: 4.8},
            {id: 52, business_name: 'Demo Clearflow Plumbing', full_name: 'Morgan (sample)', business_category: 'Plumber', average_rating: 4.6},
            {id: 53, business_name: 'Demo Neat & Tidy', full_name: 'Taylor (sample)', business_category: 'Cleaner', average_rating: 4.9}
        ];
        const visited = dateAt(today, -1);
        return {
            id: 100,
            providers,
            family: [{id: 1, name: 'Alex (sample)', relationship: 'Sibling', age: 27}],
            vehicles: [{id: 1, vehicle_type: 'Car', vehicle_number: 'DEMO-204', vehicle_model: 'Sample hatchback'}],
            requests: [
                {id: 1, title: 'Balcony drain check', description: 'Water drains slowly after the rain.', request_type: 'private', mine: true, flat_number: 'A-204', status: 'in_progress', assigned_business_name: providers[1].business_name, created_at: visited + 'T05:00:00Z'},
                {id: 2, title: 'Lobby light needs replacement', description: 'One ceiling light near the east entrance is out.', request_type: 'public', mine: false, flat_number: 'B-102', status: 'pending', created_at: now}
            ],
            visitors: [
                {id: 1, visitor_name: 'Sample parcel delivery', purpose: 'Parcel drop-off', status: 'pending', permission_status: 'pending', created_at: now},
                {id: 2, visitor_name: 'Jordan (sample)', purpose: 'Family visit', status: 'exited', permission_status: 'allowed', entry_time: visited + 'T06:15:00Z', exit_time: visited + 'T08:30:00Z', decision_at: visited + 'T06:12:00Z', created_at: visited + 'T06:12:00Z'},
                {id: 3, visitor_name: 'Sample maintenance technician', purpose: 'Balcony drain inspection', status: 'pending', permission_status: 'pre-approved', is_pre_approved: true, expected_date: dateAt(today, 1), expected_time: '14:00', created_at: now}
            ],
            payments: [
                {id: 1, description: 'Sample monthly society dues', amount: 2450, status: 'pending', payment_type: 'society_bill', due_date: dateAt(today, 7), online_available: true, can_submit_proof: false},
                {id: 2, description: 'Sample parking permit renewal', amount: 350, status: 'pending', payment_type: 'society_bill', due_date: dateAt(today, 12), online_available: false, can_submit_proof: true},
                {id: 3, description: 'Sample previous month’s society dues', amount: 2450, status: 'paid', payment_type: 'society_bill', paid_date: visited, online_available: false, can_submit_proof: false}
            ],
            orders: {},
            announcements: [
                {id: 1, title: 'Lift service on Thursday', content: 'The east lift will be inspected between 10:00 AM and noon. Please use the west lift during this window.', created_at: now, unread: true},
                {id: 2, title: 'Community clean-up this weekend', content: 'Meet in the courtyard at 9:00 AM. Gloves and bags will be provided.', created_at: visited + 'T05:00:00Z', unread: true},
                {id: 3, title: 'Recycling collection update', content: 'Dry recyclables should be placed in the labeled bins by the main entrance.', created_at: dateAt(today, -3) + 'T05:00:00Z', unread: false}
            ],
            reviews: [{id: 1, target_id: 51, target_name: providers[0].business_name, reviewer_name: 'Sample Resident', rating: 5, review_text: 'The lobby light was fixed in one visit.', created_at: now}],
            activities: [
                {id: 1, action: 'Visitor Approved', description: 'Pre-approved a sample maintenance visit', created_at: now},
                {id: 2, action: 'Payment Confirmed', description: 'Recorded previous month’s sample dues', created_at: visited + 'T05:00:00Z'}
            ]
        };
    }

    window.UrvoicDemo.register('resident', ({state, method, path, query, body, now, today, fail}) => {
        const sample = state.residentFixtures ||= seed(today, now);
        const input = body && typeof body.entries === 'function' ? Object.fromEntries(body.entries()) : body || {};
        const identify = rows => rows.find(row => row.id === Number(path.split('/')[3]));
        const next = () => ++sample.id;
        const take = (rows, key, message, item) => {
            if (!item) return fail(message, 404);
            rows.splice(rows.indexOf(item), 1);
            return ok({message: key});
        };
        const activity = (action, description) => sample.activities.unshift({id: next(), action, description, created_at: now});
        const unread = () => sample.announcements.filter(item => item.unread).length;
        for (const [base, rows, key, name] of [
            ['/api/family-members', sample.family, 'family_members', 'family member'],
            ['/api/vehicles', sample.vehicles, 'vehicles', 'vehicle']
        ]) {
            if (path === base && method === 'GET') return ok({[key]: rows});
            if (path === base && method === 'POST') {
                const family = key === 'family_members';
                const age = input.age === '' || input.age == null ? null : Number(input.age);
                const item = family
                    ? {name: text(input.name), relationship: text(input.relationship), age}
                    : {vehicle_type: text(input.vehicle_type), vehicle_number: text(input.vehicle_number).toUpperCase(), vehicle_model: text(input.vehicle_model)};
                if (family && (!item.name || !item.relationship || (age !== null && (!Number.isInteger(age) || age < 0 || age > 120)))) return fail('Enter a name, relationship and valid age.');
                if (!family && (!item.vehicle_type || !item.vehicle_number)) return fail('Enter a vehicle type and registration number.');
                if (!family && rows.some(row => row.vehicle_number === item.vehicle_number)) return fail('This vehicle is already listed.', 409);
                item.id = next();
                rows.unshift(item);
                return ok({[family ? 'member_id' : 'vehicle_id']: item.id, message: 'Sample ' + name + ' added.'});
            }
            if (path.startsWith(base + '/') && method === 'DELETE') return take(rows, 'Sample ' + name + ' removed.', 'This record no longer exists.', identify(rows));
        }
        if (path === '/api/activity-logs' && method === 'GET') return ok({activities: sample.activities});
        if (path === '/api/maintenance-requests' && method === 'GET') {
            return ok({requests: sample.requests.filter(row => (!query.has('mine') || row.mine) && (!query.has('type') || query.get('type') === row.request_type))});
        }
        if (path === '/api/maintenance-requests' && method === 'POST') {
            if (!text(input.title) || !text(input.description) || !['private', 'public'].includes(input.request_type)) return fail('Choose a category and describe your request.');
            const item = {id: next(), title: text(input.title), description: text(input.description), request_type: input.request_type, photo_url: image(input.photo), mine: true, flat_number: 'A-204', status: 'pending', created_at: now};
            sample.requests.unshift(item);
            activity('Maintenance request submitted', item.title);
            return ok({request_id: item.id, message: 'Sample maintenance request created.'});
        }
        if (/^\/api\/maintenance-requests\/\d+$/.test(path) && method === 'DELETE') return take(sample.requests, 'Sample maintenance request removed.', 'Request not found.', sample.requests.find(row => row.mine && row === identify(sample.requests)));
        if (path === '/api/visitor-log' && method === 'GET') {
            return ok({visitors: sample.visitors.filter(row => ['status','permission_status'].every(key => !query.has(key) || query.get(key) === row[key]))});
        }
        if (path === '/api/visitor-log/pre-approve' && method === 'POST') {
            const name = text(input.visitor_name), purpose = text(input.purpose), time = text(input.expected_time), date = text(input.expected_date);
            if (!name || name.length > 100 || !purpose || purpose.length > 200) return fail('Enter a visitor name and purpose.');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return fail('Choose a valid visit date and time.');
            const item = {id: next(), visitor_name: name, purpose, expected_date: date, expected_time: time, status: 'pending', permission_status: 'pre-approved', is_pre_approved: true, created_at: now};
            sample.visitors.unshift(item);
            activity('Visitor Approved', name);
            return ok({visitor_id: item.id, message: 'Visitor pre-approved in this demo. No message was sent.'});
        }
        if (/^\/api\/visitor-log\/\d+\/permission$/.test(path) && method === 'POST') {
            const item = identify(sample.visitors);
            if (!item) return fail('Visitor not found.', 404);
            if (item.permission_status !== 'pending') return fail('A decision already exists.', 409);
            if (!['allow','deny'].includes(input.action)) return fail('Choose Allow or Decline.');
            const allowed = input.action === 'allow';
            item.permission_status = allowed ? 'allowed' : 'denied';
            item.status = allowed ? 'pending' : 'denied';
            item.decision_at = now;
            activity(allowed ? 'Visitor Approved' : 'Visitor Denied', item.visitor_name);
            return ok({message: allowed ? 'Sample visitor allowed. Awaiting check-in.' : 'Sample visitor declined.'});
        }
        if (path === '/api/businesses' && method === 'GET') return ok({businesses: sample.providers});
        const targets = () => [
            ...sample.providers.map(item => ({id: item.id, name: item.business_name, category: 'business'})),
            {id: 54, name: 'Demo Main Gate Team', category: 'guard'}
        ];
        if (path === '/api/reviews/targets' && method === 'GET') return ok({targets: targets()});
        if (path === '/api/reviews' && method === 'GET') return ok({reviews: sample.reviews});
        if (path === '/api/reviews' && method === 'POST') {
            const recipient = targets().find(item => item.id === Number(input.target_id));
            const rating = Number(input.rating);
            if (!recipient || !Number.isInteger(rating) || rating < 1 || rating > 5 || !text(input.review_text)) return fail('Choose a recipient and rating, and enter a review.');
            const review = {id: next(), target_id: recipient.id, target_name: recipient.name, reviewer_name: 'Demo Resident', rating, review_text: text(input.review_text), photo_url: image(input.photo), created_at: now};
            sample.reviews.unshift(review);
            return ok({review_id: review.id, message: 'Sample review saved.'});
        }
        if (path === '/api/announcements' && method === 'GET') return ok({announcements: sample.announcements});
        if (path === '/api/announcements/unread' && method === 'GET') return ok({unread_count: unread()});
        if (/^\/api\/announcements\/\d+\/seen$/.test(path) && method === 'POST') {
            const item = identify(sample.announcements);
            if (!item) return fail('Announcement not found.', 404);
            item.unread = false;
            return ok({unread_count: unread()});
        }
        if (path === '/api/payments' && method === 'GET') return ok({payments: sample.payments.map(row => ({payee_name: 'Demo Society • no real payments', ...row}))});
        const paymentAction = path.match(/^\/api\/payments\/\d+\/(pay|verify|proof)$/);
        if (paymentAction && method === 'POST') {
            const row = identify(sample.payments);
            if (!row) return fail('Sample bill not found.', 404);
            if (row.status !== 'pending' || row.proof?.status === 'submitted') return fail('This sample bill is paid or already under review.', 409);
            if (paymentAction[1] === 'proof') {
                if (!row.can_submit_proof || !image(input.photo) || text(input.note).length > 500) return fail('Choose a valid sample receipt image and check your note.');
                const photo = image(input.photo);
                const encoded = photo.slice(photo.indexOf(',') + 1);
                const content = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
                const photoUrl = URL.createObjectURL(new Blob([content], {type: photo.slice(5, photo.indexOf(';'))}));
                row.proof = {status: 'submitted', note: text(input.note), submitted_at: now, photo_url: photoUrl};
                row.can_submit_proof = false;
                return ok({message: 'Sample proof saved for review in this demo only.'});
            }
            if (!row.online_available) return fail('Simulation is not available on this sample bill.', 409);
            if (paymentAction[1] === 'pay') {
                const order = sample.orders[row.id] ||= 'demo_order_' + row.id;
                return ok({key: 'demo_only', amount: row.amount * 100, currency: 'INR', order_id: order});
            }
            const order = sample.orders[row.id];
            if (!order || input.razorpay_order_id !== order || !text(input.razorpay_payment_id).startsWith('demo') || !text(input.razorpay_signature).startsWith('demo')) return fail('Only simulated checkout can update this sample bill.');
            row.status = 'paid';
            row.paid_date = today;
            row.online_available = false;
            activity('Payment Confirmed', 'Simulated checkout for ' + row.description);
            return ok({message: 'Payment simulated. No money moved.'});
        }
    });
})();
