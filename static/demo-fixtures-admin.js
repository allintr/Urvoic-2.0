(() => {
    'use strict';

    const receipt = URL.createObjectURL(new Blob([
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">' +
        '<rect width="640" height="400" fill="#eef7f2"/><rect x="65" y="45" width="510" height="310" rx="16" fill="white"/>' +
        '<g fill="#17473d" text-anchor="middle" font-family="sans-serif"><text x="320" y="143" font-size="34">Sample receipt</text>' +
        '<text x="320" y="220" font-size="26">Maple Grove Society</text><text x="320" y="279" font-size="21">Demo only · No money transferred</text></g></svg>'], {type: 'image/svg+xml'}));

    window.UrvoicDemo.register('admin', ctx => {
        const {method, path, query, now, today, state, fail} = ctx;
        const body = ctx.body instanceof FormData ? Object.fromEntries(ctx.body) : (ctx.body || {});
        const trim = value => String(value ?? '').trim();
        const offset = hours => new Date(Date.parse(now) + hours * 3600000).toISOString();
        const ok = fields => ({success: true, ...fields});
        const message = text => ok({message: text});
        const selected = (rows, id) => rows.find(row => row.id === Number(id));
        const remove = (rows, id) => rows.splice(rows.findIndex(row => row.id === Number(id)), 1);
        const member = (id, full_name, user_type, flat_number = '', role = user_type) =>
            ({id, full_name, flat_number, user_type, role, phone: 'Demo number', email: 'member-' + id + '@example.invalid'});

        const demo = state.admin ??= {
            next: 1200,
            residents: [
                member(901, 'Demo Resident', 'resident', 'A-204'),
                {...member(902, 'Demo Admin', 'resident', 'A-101', 'admin'), is_main_admin: true},
                member(905, 'Leena Example', 'resident', 'B-105')
            ],
            guards: [member(903, 'Demo Guard', 'guard')],
            applicants: [member(907, 'Arjun Example', 'resident', 'A-205'), member(908, 'Divya Example', 'guard')],
            joins: [{id: 906, requester_id: 909, requester_name: 'Sam Example', requester_email: 'sam@example.invalid', user_type: 'resident'}],
            announcements: [
                {id: 11, title: 'Lift inspection on Saturday', content: 'Please use the east lift between 10 am and noon.', created_at: offset(-26)},
                {id: 12, title: 'Community garden morning', content: 'Meet by the clubhouse at 9 am on Sunday.', created_at: offset(-53)}
            ],
            businesses: [
                {id: 904, business_name: 'Maple Grove Repairs', business_category: 'Maintenance', business_description: 'Repairs and upkeep', phone: 'Demo number', email: 'repairs@example.invalid'},
                {id: 910, business_name: 'Cedar Example Services', business_category: 'Cleaning', business_description: 'Common-area cleaning', phone: 'Demo number', email: 'cedar@example.invalid'}
            ],
            requests: [
                {id: 31, title: 'Lobby light is flickering', description: 'Check the fixture beside the east lift.', flat_number: 'A-204', request_type: 'public', is_public: true, status: 'pending', created_at: offset(-2)},
                {id: 32, title: 'Clubhouse door repair', description: 'Tighten the lower hinge.', flat_number: 'Society', request_type: 'public', is_public: true, status: 'in_progress', assigned_business_id: 904, assigned_business_name: 'Maple Grove Repairs', created_at: offset(-26)},
                {id: 33, title: 'Water filter checked', description: 'Routine inspection completed.', flat_number: 'B-105', request_type: 'private', is_public: false, status: 'completed', created_at: offset(-50)}
            ],
            visitors: [
                {id: 46, visitor_name: 'Guest for Demo Admin', flat_number: 'QA-1234', purpose: 'Guest', status: 'pending', permission_status: 'pending', resident_approval_required: true, can_decide_as_host: true, created_at: offset(-0.1)},
                {id: 41, visitor_name: 'Sample parcel courier', flat_number: 'A-204', purpose: 'Delivery', status: 'pending', permission_status: 'pending', resident_approval_required: true, created_at: offset(-0.25)},
                {id: 42, visitor_name: 'Sample lift technician', flat_number: 'Society', purpose: 'Service visit', status: 'pending', permission_status: 'pending', resident_approval_required: false, created_at: offset(-0.5)},
                {id: 43, visitor_name: 'Sample garden contractor', flat_number: 'Society', purpose: 'Service visit', status: 'inside', permission_status: 'approved', created_at: offset(-2), entry_time: offset(-2)},
                {id: 44, visitor_name: 'Sample grocery courier', flat_number: 'B-105', purpose: 'Delivery', status: 'exited', permission_status: 'approved', created_at: offset(-3), entry_time: offset(-3), exit_time: offset(-2.75)},
                {id: 45, visitor_name: 'Sample guest', flat_number: 'A-204', purpose: 'Guest', status: 'pending', permission_status: 'pre-approved', is_pre_approved: true, expected_date: today, expected_time: '18:30', created_at: offset(-4)}
            ],
            shiftReports: [{
                id: 51, guard_name: 'Demo Guard', shift_date: offset(-8).slice(0, 10),
                shift_start_time: offset(-8), shift_end_time: offset(-2),
                duration_minutes: 360, created_at: offset(-1.9), total_visitors: 9, total_service_providers: 2,
                incidents: 'Main gate inspected during handover. No incidents.', notes: 'Evening team informed about the scheduled lift technician.'
            }],
            payments: [
                {id: 61, payer_name: 'Demo Resident', flat_number: 'A-204', description: 'Sample maintenance dues', amount: 2500, status: 'pending', due_date: today, proof: {status: 'submitted', note: 'Fictional transfer for review practice.', photo_url: receipt}},
                {id: 62, payer_name: 'Leena Example', flat_number: 'B-105', description: 'Sample garden maintenance', amount: 850, status: 'pending', due_date: today, proof: {status: 'submitted', note: 'Second sample proof for approval or rejection practice.', photo_url: receipt}},
                {id: 63, payer_name: 'Demo Resident', flat_number: 'A-204', description: 'Sample water contribution', amount: 600, status: 'paid', due_date: today, paid_date: offset(-20)}
            ],
            platformBills: [{id: 71, description: 'Sample Urvoic platform bill', amount: 1499, status: 'pending', due_date: today, online_available: false, recipient_type: 'society_admin'}],
            family: [{id: 81, name: 'Mira Example', relationship: 'Sibling'}],
            vehicles: [{id: 82, vehicle_type: 'Car', vehicle_number: 'DEMO 0204'}],
            activities: [
                {action: 'Announcement Created', description: 'Posted the sample lift inspection notice.', created_at: offset(-26)},
                {action: 'User Approved', description: 'Approved a sample resident request.', created_at: offset(-27)}
            ]
        };
        const next = () => ++demo.next;
        const record = (action, description) => demo.activities.unshift({action, description, created_at: now});
        const list = (key, data) => ok({[key]: data});
        const pendingVisitors = () => demo.visitors.filter(visitor => visitor.permission_status === 'pending');
        const billResidents = () => demo.residents.filter(row => row.role === 'resident');
        const memberLists = {
            '/api/admin/approval-requests': ['requests', demo.joins],
            '/api/admin/residents/pending': ['pending_residents', demo.applicants.filter(row => row.role === 'resident')],
            '/api/admin/guards/pending': ['pending_guards', demo.applicants.filter(row => row.role === 'guard')],
            '/api/admin/residents/all': ['residents', demo.residents],
            '/api/admin/guards/all': ['guards', demo.guards],
            '/api/businesses': ['businesses', demo.businesses]
        };

        if (method === 'GET') {
            if (Object.hasOwn(memberLists, path)) return list(...memberLists[path]);
            if (path === '/api/admin/stats') return ok({
                residents: demo.residents.length,
                pending_requests: demo.requests.filter(row => row.status === 'pending').length,
                visitors_today: demo.visitors.filter(row => row.entry_time?.slice(0, 10) === today).length,
                dues_collected: demo.payments.reduce((total, row) => total + (row.status === 'paid' ? row.amount : 0), 0)
            });
            if (path === '/api/activity-logs') return list('activities', demo.activities);
            if (path === '/api/visitor-logs/history') return list('visitors', demo.visitors);
            if (path === '/api/visitors/pending') return list('pending_visitors', pendingVisitors());
            if (path === '/api/shift-reports') return list('reports', demo.shiftReports);
            const shiftId = path.match(/^\/api\/shift-reports\/(\d+)$/)?.[1];
            if (shiftId) {
                const report = selected(demo.shiftReports, shiftId);
                return report ? ok({report}) : fail('Sample shift report not found.', 404);
            }
            if (path === '/api/platform-bills') return list('bills', demo.platformBills);
            if (path === '/api/payments') return list('payments', demo.payments);
            if (path === '/api/admin/bill-recipients') return list('residents', billResidents().map(row =>
                ({id: row.id, name: row.full_name, flat: row.flat_number})));
        }

        if (path === '/api/visitor-log/pre-approve' && method === 'POST') {
            const name = trim(body.visitor_name), purpose = trim(body.purpose);
            const date = trim(body.expected_date), time = trim(body.expected_time), phone = trim(body.visitor_phone);
            if (!name || name.length > 100 || !purpose || purpose.length > 200 || phone.length > 20)
                return fail('Enter a visitor name and purpose, and check the phone length.');
            const todayIST = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', dateStyle: 'short'}).format(new Date(now));
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayIST || !Number.isFinite(Date.parse(date)) ||
                new Date(date).toISOString().slice(0, 10) !== date || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
                return fail('Choose a valid visit date and time.');
            const visitor = {id: next(), visitor_name: name, purpose, visitor_phone: phone,
                flat_number: 'QA-1234', expected_date: date, expected_time: time, status: 'pending',
                permission_status: 'pre-approved', is_pre_approved: true, created_at: now};
            demo.visitors.unshift(visitor);
            record('Visitor Pre-approved', 'Pre-approved a sample visitor.');
            return ok({visitor_id: visitor.id, message: 'Visitor pre-approved in this demo. No message was sent.'});
        }

        const memberAction = path.match(/^\/api\/admin\/(residents|guards)\/(approve|reject)$/);
        if (method === 'POST' && memberAction) {
            const [type, action] = memberAction.slice(1);
            const applicant = selected(demo.applicants, body.user_id);
            if (!applicant || applicant.role !== (type === 'residents' ? 'resident' : 'guard'))
                return fail('Sample request not found.', 404);
            remove(demo.applicants, applicant.id);
            if (action === 'approve') demo[type].push(applicant);
            record(action === 'approve' ? 'User Approved' : 'User Denied', 'Reviewed a sample membership request.');
            return message(action === 'approve' ? 'Sample member approved.' : 'Sample request rejected.');
        }
        if (method === 'POST' && /^\/api\/admin\/(approve|reject)-join-request$/.test(path)) {
            const join = selected(demo.joins, body.request_id);
            if (!join) return fail('Sample join request not found.', 404);
            remove(demo.joins, join.id);
            if (path.includes('/approve-')) demo.residents.push(member(join.requester_id, join.requester_name, 'resident', 'B-108'));
            return message('Sample join request reviewed.');
        }
        if (method === 'POST' && /^\/api\/admin\/(promote-resident|demote-admin)$/.test(path)) {
            const resident = selected(demo.residents, body.user_id);
            const promote = path.endsWith('/promote-resident');
            if (!resident || resident.is_main_admin || resident.role !== (promote ? 'resident' : 'admin'))
                return fail('This sample member cannot change role.', 400);
            resident.role = promote ? 'admin' : 'resident';
            return message(promote ? 'Sample resident promoted.' : 'Sample admin demoted.');
        }

        if (path === '/api/announcements') {
            if (method === 'GET') return list('announcements', demo.announcements);
            if (method === 'POST') {
                if (!trim(body.title) || !trim(body.content)) return fail('Enter a title and announcement.');
                demo.announcements.unshift({id: next(), title: trim(body.title), content: trim(body.content), created_at: now});
                record('Announcement Created', 'Posted a sample announcement.');
                return message('Sample notice published. No one was notified.');
            }
        }
        const announcementId = path.match(/^\/api\/announcements\/(\d+)$/)?.[1];
        if (announcementId && (method === 'PUT' || method === 'DELETE')) {
            const row = selected(demo.announcements, announcementId);
            if (!row) return fail('Sample notice not found.', 404);
            if (method === 'DELETE') remove(demo.announcements, row.id);
            else {
                if (!trim(body.title) || !trim(body.content)) return fail('Enter a title and announcement.');
                Object.assign(row, {title: trim(body.title), content: trim(body.content)});
            }
            return message('Sample notice updated.');
        }
        if (path === '/api/maintenance-requests') {
            if (method === 'GET') return list('requests', demo.requests.filter(row =>
                (!query.get('type') || query.get('type') === row.request_type) &&
                (!query.get('status') || query.get('status') === row.status)));
            if (method === 'POST') {
                if (!trim(body.title) || !trim(body.description)) return fail('Enter a work title and description.');
                const id = next();
                demo.requests.unshift({id, title: trim(body.title), description: trim(body.description),
                    request_type: 'public', is_public: true, status: 'pending', flat_number: 'Society', created_at: now});
                record('Maintenance Request Created', 'Created a sample society maintenance request.');
                return ok({request_id: id, message: 'Sample maintenance request created.'});
            }
        }
        const maintenance = path.match(/^\/api\/maintenance-requests\/(\d+)(?:\/(assign|status))?$/);
        if (maintenance && (method === 'POST' || method === 'DELETE')) {
            const row = selected(demo.requests, maintenance[1]);
            if (!row) return fail('Sample request not found.', 404);
            if (method === 'DELETE' && !maintenance[2]) remove(demo.requests, row.id);
            else if (method === 'POST' && maintenance[2] === 'assign') {
                const business = body.business_id == null ? null : selected(demo.businesses, body.business_id);
                if (body.business_id != null && !business) return fail('Sample provider not found.', 404);
                row.assigned_business_id = business?.id ?? null;
                row.assigned_business_name = business?.business_name ?? null;
            } else if (method === 'POST' && maintenance[2] === 'status') {
                if (!['pending', 'in_progress', 'completed', 'closed'].includes(body.status)) return fail('Choose a valid status.');
                row.status = body.status;
            } else return;
            return message('Sample maintenance updated.');
        }

        const hostPermission = path.match(/^\/api\/visitor-log\/(\d+)\/permission$/);
        if (method === 'POST' && hostPermission) {
            const row = selected(pendingVisitors(), Number(hostPermission[1]));
            if (!row?.can_decide_as_host) return fail('Only the selected host may decide this sample request.',403);
            if (!['allow','deny'].includes(body.action)) return fail('Choose Allow or Deny.');
            row.permission_status = row.status = body.action === 'allow' ? 'allowed' : 'denied';
            return message('Demo visitor decision saved.');
        }

        if (method === 'POST' && ['/api/visitors/approve', '/api/visitors/reject'].includes(path)) {
            const row = selected(pendingVisitors(), body.visitor_id);
            if (!row || row.resident_approval_required) return fail('This sample visitor is not awaiting an admin decision.');
            const approve = path.endsWith('/approve');
            row.permission_status = approve ? 'approved' : 'rejected';
            row.status = approve ? 'pending' : 'denied';
            return message(approve ? 'Sample visitor approved.' : 'Sample visitor denied.');
        }

        if (method === 'POST' && path === '/api/admin/create-bill') {
            const amount = Number(body.amount);
            if (!trim(body.title) || !/^\d{4}-\d{2}-\d{2}$/.test(trim(body.due_date)) || !Number.isFinite(amount) || amount <= 0)
                return fail('Enter a title, amount and due date.');
            const recipients = billResidents().filter(row => body.recipient_id == null || row.id === Number(body.recipient_id));
            if (!recipients.length) return fail('No eligible sample residents found.', 404);
            recipients.forEach(row => demo.payments.unshift({id: next(), payer_name: row.full_name, flat_number: row.flat_number,
                description: trim(body.title) + (trim(body.description) ? ': ' + trim(body.description) : ''),
                amount, due_date: body.due_date, status: 'pending', online_available: false}));
            return message('Sample bill created. No payment request was sent.');
        }
        if (method === 'POST' && ['/api/payments/mark-paid', '/api/admin/payments/send-reminder'].includes(path)) {
            const bill = selected(demo.payments, body.payment_id);
            if (!bill || bill.status !== 'pending') return fail('Pending sample bill not found.', 404);
            if (path.endsWith('/send-reminder')) {
                record('Reminder Sent', 'Simulated a reminder for a sample bill.');
                return message('Sample reminder recorded. No message was sent.');
            }
            bill.status = 'paid';
            bill.paid_date = now;
            return message('Sample receipt recorded. No money moved.');
        }
        const review = path.match(/^\/api\/payments\/(\d+)\/proof\/review$/)?.[1];
        if (method === 'POST' && review) {
            const bill = selected(demo.payments, review);
            if (bill?.proof?.status !== 'submitted' || bill.status !== 'pending') return fail('No sample proof is awaiting review.', 404);
            if (!['approve', 'reject'].includes(body.action)) return fail('Choose approve or reject.');
            const approve = body.action === 'approve';
            Object.assign(bill.proof, {status: approve ? 'approved' : 'rejected', review_note: trim(body.note)});
            if (approve) Object.assign(bill, {status: 'paid', paid_date: now});
            return message('Sample review recorded. No money moved.');
        }

        const profile = path.match(/^\/api\/(family-members|vehicles)(?:\/(\d+))?$/);
        if (profile) {
            const family = profile[1] === 'family-members';
            const rows = family ? demo.family : demo.vehicles;
            const keys = family ? ['name', 'relationship'] : ['vehicle_type', 'vehicle_number'];
            if (method === 'GET' && !profile[2]) return list(family ? 'family_members' : 'vehicles', rows);
            if (method === 'POST' && !profile[2]) {
                const data = Object.fromEntries(keys.map(key => [key, trim(body[key])]));
                if (keys.some(key => !data[key])) return fail('Complete both sample fields.');
                rows.push({id: next(), ...data});
                return message('Sample record saved.');
            }
            if (method === 'DELETE' && profile[2]) {
                if (!selected(rows, profile[2])) return fail('Sample record not found.', 404);
                remove(rows, profile[2]);
                return message('Sample record removed.');
            }
        }
    });
})();
