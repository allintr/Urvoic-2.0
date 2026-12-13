// Local, fictional gate operations. Data exists only in this demo tab.
window.UrvoicDemo.register('guard', ({ method, path, query, body, state, now, today, fail }) => {
    const society = 'Maple Grove Society';
    const guard = { guard_id: 903, guard_name: 'Demo Guard', society_name: society };
    const dateAfter = days => new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    const localTime = (date, time) => new Date(date + 'T' + time + ':00+05:30').toISOString();
    const beforeNow = minutes => new Date(Date.parse(now) - minutes * 60000).toISOString();
    const directory = [
        { id: 902, full_name: 'Demo Admin', flat_number: 'QA-1234', role: 'admin', phone: null },
        { id: 901, full_name: 'Aarav Shah', flat_number: 'A-101', role: 'resident', phone: null },
        { id: 905, full_name: 'Meera Shah', flat_number: 'A-101', role: 'resident', phone: null },
        { id: 906, full_name: 'Riya Patel', flat_number: 'B-204', role: 'resident', phone: null },
        { id: 907, full_name: 'Neel Rao', flat_number: 'C-302', role: 'resident', phone: null },
    ];
    const visitor = (id, visitor_name, flat_number, purpose, fields = {}) => ({
        id, visitor_name, flat_number, purpose, ...guard, visitor_phone: '', visitor_id_type: null,
        visitor_id_number: null, entry_time: null, exit_time: null, decision_at: null,
        is_pre_approved_service: false, service_provider_name: null,
        expected_date: null, expected_time: null, is_pre_approved: false,
        status: 'permission_requested', permission_status: 'pending', created_at: beforeNow(10), ...fields,
    });
    const demo = state.guardOps ??= {
        nextVisitor: 9200, nextReport: 9300,
        visitors: [
            visitor(9101, 'Parcel delivery', 'A-101', 'Delivery', { status: 'approved', permission_status: 'approved', decision_at: beforeNow(3) }),
            visitor(9102, 'Milan Desai', 'B-204', 'Guest', { status: 'pre_approved', permission_status: 'pre-approved', expected_date: today, expected_time: '17:30', is_pre_approved: true }),
            visitor(9103, 'Water filter technician', 'C-302', 'Maintenance', { status: 'pre_approved', permission_status: 'pre-approved', expected_date: dateAfter(1), expected_time: '10:30', is_pre_approved: true }),
            visitor(9104, 'Anika Roy', 'C-302', 'Guest'),
            visitor(9105, 'Lift service technician', 'A-101', 'Maintenance', { status: 'inside', permission_status: 'approved', entry_time: beforeNow(35), created_at: beforeNow(40) }),
            visitor(9107, 'Supply delivery', 'B-204', 'Delivery', { status: 'exited', permission_status: 'approved', entry_time: beforeNow(95), exit_time: beforeNow(80), created_at: beforeNow(100) }),
            visitor(9106, 'Unscheduled courier', 'B-204', 'Delivery', { status: 'denied', permission_status: 'denied', decision_at: beforeNow(75), created_at: beforeNow(80) }),
        ],
        gates: [
            { id: 9151, gate_name: 'Main Entrance', status: 'open', updated_by_name: guard.guard_name },
            { id: 9152, gate_name: 'Service Entrance', status: 'closed', updated_by_name: guard.guard_name },
        ],
        reports: [{
            id: 9191, ...guard, shift_date: dateAfter(-1),
            shift_start_time: localTime(dateAfter(-1), '08:00'), shift_end_time: localTime(dateAfter(-1), '16:00'),
            duration_minutes: 480, total_visitors: 6, total_service_providers: 2, incidents: 'Service gate closed at end of shift.',
            notes: 'Handed over visitor log to the evening team.', created_at: localTime(dateAfter(-1), '16:05'),
        }],
        approvalTimers: {},
    };
    const advancePermissions = () => {
        for (const row of demo.visitors) {
            const due = demo.approvalTimers[row.id];
            if (due !== undefined && Date.parse(now) >= due) {
                row.status = 'approved';
                row.permission_status = 'approved';
                row.decision_at = now;
                delete demo.approvalTimers[row.id];
            }
        }
    };
    const isReady = row => ['approved', 'allowed', 'pre-approved'].includes(row.permission_status)
        && !['inside', 'exited', 'denied'].includes(row.status) && (!row.expected_date || row.expected_date === today);
    if (method === 'GET' && path === '/api/guard/residents') return { success: true, residents: directory };
    if (path === '/api/visitor-log') {
        if (method === 'GET') {
            advancePermissions();
            const matches = row => ['status', 'permission_status'].every(key => !query.get(key) || row[key] === query.get(key));
            return { success: true, visitors: demo.visitors.filter(matches) };
        }
        if (method === 'POST') {
            const { visitor_name, visitor_phone, flat_number, resident_id, purpose } = body || {};
            if (![visitor_name, visitor_phone, flat_number].every(value => typeof value === 'string' && value.trim())) {
                return fail('Enter the visitor name, phone number and flat');
            }
            const flat = flat_number.trim().toUpperCase();
            const hosts = directory.filter(person => person.flat_number === flat);
            if (resident_id === undefined && hosts.length > 1) return fail('Select which resident should approve this visitor', 409);
            if (resident_id !== undefined && (!Number.isInteger(resident_id) || resident_id <= 0)) return fail('Select a valid resident');
            const host = resident_id === undefined ? hosts[0] : hosts.find(person => person.id === resident_id);
            if (!host) return fail('No matching approved resident for this flat', 404);
            const id = demo.nextVisitor++;
            // Do not keep submitted phone numbers in the demo. No resident is actually contacted.
            demo.visitors.unshift(visitor(id, visitor_name.trim(), flat, typeof purpose === 'string' ? purpose : '', { created_at: now }));
            demo.approvalTimers[id] = Date.parse(now) + 5000;
            return { success: true, visitor_id: id, message: 'Demo request logged. The sample resident approves in 5 seconds; refresh to check in.' };
        }
    }
    if (method === 'GET' && path === '/api/visitors/expected') {
        advancePermissions();
        return { success: true, visitors: demo.visitors.filter(isReady).map(({ id, visitor_name, flat_number, purpose,
            expected_date, expected_time, is_pre_approved }) => ({ id, visitor_name, flat_number, purpose,
            expected_date, expected_time, is_pre_approved })) };
    }
    if (method === 'POST' && path === '/api/visitors/mark-entry') {
        advancePermissions();
        const row = demo.visitors.find(item => item.id === body?.visitor_id);
        if (!row) return fail('Visitor not found', 404);
        if (!isReady(row)) return fail('This visitor is not ready to check in', 409);
        row.status = 'inside';
        row.entry_time = now;
        return { success: true, message: 'Visitor checked in' };
    }
    if (method === 'GET' && path === '/api/visitors/inside') {
        return { success: true, visitors_inside: demo.visitors.filter(row => row.status === 'inside') };
    }
    if (method === 'POST' && /^\/api\/visitor-log\/\d+\/exit$/.test(path)) {
        return fail('Visitor exit recording has been retired', 410);
    }
    if (method === 'GET' && path === '/api/gates') return { success: true, gates: demo.gates };
    const gateId = /^\/api\/gates\/(\d+)\/status$/.exec(path);
    if (method === 'POST' && gateId) {
        const gate = demo.gates.find(row => row.id === Number(gateId[1]));
        if (!gate) return fail('Gate not found', 404);
        if (!['open', 'closed'].includes(body?.status)) return fail('Enter a valid gate status');
        gate.status = body.status;
        return { success: true, message: `Gate marked ${gate.status} in this demo` };
    }
    if (path === '/api/shift-reports') {
        if (method === 'GET') {
            const limit = Math.max(1, Math.min(parseInt(query.get('limit'), 10) || 30, 50));
            return { success: true, reports: query.has('limit') ? demo.reports.slice(0, limit) : demo.reports };
        }
        if (method === 'POST') {
            const { shift_date = today, shift_start_time, shift_end_time, notes = '', incidents = '', total_service_providers = 0 } = body || {};
            const validDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
                && new Date(date).toISOString().slice(0, 10) === date;
            const parseShiftTime = value => {
                if (typeof value !== 'string' || !validDay(value.slice(0, 10))
                    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)) return NaN;
                return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + '+05:30');
            };
            if (!validDay(shift_date)) return fail('Enter a valid shift date');
            if (![notes, incidents].every(value => typeof value === 'string' && value.length <= 2000)) return fail('Report notes must be 2,000 characters or less');
            if (!Number.isInteger(total_service_providers) || total_service_providers < 0 || total_service_providers > 100000) return fail('Enter a valid service provider count');
            const start = parseShiftTime(shift_start_time);
            const end = parseShiftTime(shift_end_time);
            if (!Number.isFinite(start) || !Number.isFinite(end)) return fail('Enter valid shift start and end times');
            if (end <= start) return fail('Choose an end time after the start time');
            const id = demo.nextReport++;
            demo.reports.unshift({
                id, ...guard, shift_date, shift_start_time: new Date(start).toISOString(), shift_end_time: new Date(end).toISOString(),
                duration_minutes: Math.floor((end - start) / 60000),
                total_visitors: demo.visitors.filter(row => Date.parse(row.entry_time) >= start && Date.parse(row.entry_time) < end).length,
                total_service_providers, notes: notes.trim(), incidents: incidents.trim(), created_at: now,
            });
            return { success: true, report_id: id, message: 'Shift report submitted successfully' };
        }
    }
});
