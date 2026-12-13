(() => {
    'use strict';

    // This script is loaded only in demo documents. Never fall through to native fetch.
    const initial = JSON.parse(document.getElementById('urvoic-demo-profile').textContent);
    const user = {...initial};
    const fixtureState = Object.create(null);
    const routes = new Map();
    const missing = new Set();
    const started = Date.now();
    const demoTime = minutes => new Date(started + minutes * 60000).toISOString();
    const day = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit'});
    const respond = (body, status = 200) => new Response(JSON.stringify(body),
        {status, headers:{'Content-Type':'application/json'}});
    const fail = (message, status = 400) => respond({success:false, message}, status);
    const ok = data => ({success:true, ...data});
    let seq = 9700;
    let rating = null;
    const rooms = [
        {id:9601, name:'Maple Grove community', access_state:'member', last_message:'The garden is open again.'},
        {id:9602, name:'Weekend activities', access_state:initial.role === 'admin' ? 'member' : 'not_requested', can_request_join:true}
    ];
    const joinRequests = [{group_id:9602, user_id:907, user_name:'Demo Neighbour', group_name:'Weekend activities'}];
    const messages = new Map([[9601, [
        {id:9651, sender_id:902, sender_name:'Demo Admin', message:'Welcome to the Maple Grove sample community.', created_at:demoTime(-45)},
        {id:9652, sender_id:907, sender_name:'Demo Neighbour', message:'The garden is open again.', created_at:demoTime(-20)}
    ]]]);
    const notices = [{
        id:9680, title:'Welcome to the demo', message:'Try the same tools as a signed-in workspace. Nothing you enter here is saved or sent.',
        type:'demo', created_at:demoTime(-5), is_read:false
    }];
    if (initial.role === 'admin') {
        notices.unshift({id:9681, title:'Sample shift report ready', message:'See an example of an overnight shift in Shift reports.',
            type:'shift_report', report_id:51, created_at:demoTime(-2), is_read:false});
    }
    const announcements = [{id:9630, title:'Water supply maintenance', content:'The water supply may pause between 11 AM and noon on Saturday. Please plan ahead.',
        created_at:demoTime(-130), unread:true}];
    const fields = new Set(['full_name','phone','bio','business_name','business_category','business_description','business_address','service_hours','flat_number','name','phone_number']);

    function register(role, handler) {
        if (role === initial.role && typeof handler === 'function') routes.set(role, handler);
    }
    window.UrvoicDemo = Object.freeze({register, missing: () => [...missing]});

    function common({method,path,body}) {
        const bag = body && typeof body === 'object' ? body : {};
        const get = method === 'GET';
        if (get && path === '/api/current-user') return ok({user});
        if (path === '/api/profile' && method === 'PUT') {
            if (!fields.has(bag.field) || typeof bag.value !== 'string') return fail('This demo field cannot be updated.');
            const key = bag.field === 'name' ? 'full_name' : bag.field === 'phone_number' ? 'phone' : bag.field;
            user[key] = bag.value.trim().slice(0,500);
            return ok({value:user[key], user, message:'Demo profile updated.'});
        }
        if (path === '/api/profile/photo') {
            if (method === 'POST') {
                if (typeof bag.photo !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(bag.photo)) return fail('Choose a valid image.');
                user.profile_photo = bag.photo;
            } else if (method === 'DELETE') user.profile_photo = null;
            return ok({photo_url:user.profile_photo, message:user.profile_photo ? 'Demo photo updated.' : 'Demo photo removed.'});
        }
        if (method === 'POST' && path === '/api/logout') return ok({});
        if (method === 'POST' && path === '/api/contact') return ok({message:'Demo only. No support message was sent.'});
        if (path === '/api/rating') {
            if (!get) {
                if (!Number.isInteger(bag.rating) || bag.rating < 1 || bag.rating > 5) return fail('Choose a rating from 1 to 5.');
                if (rating !== null) return respond({success:false,rating},409);
                rating = bag.rating;
            }
            return ok({rating});
        }
        if (get && path === '/api/notifications') return ok({role:initial.role, notifications:notices, unread_count:notices.filter(n=>!n.is_read).length});
        let match = path.match(/^\/api\/notifications\/(\d+)\/read$/);
        if (match && method === 'POST') {
            const notice = notices.find(n => n.id === Number(match[1]));
            if (notice) notice.is_read = true;
            return ok({});
        }
        if (get && path === '/api/announcements') return ok({announcements});
        if (get && path === '/api/announcements/unread') return ok({unread_count:announcements.filter(a=>a.unread).length});
        match = path.match(/^\/api\/announcements\/(\d+)\/seen$/);
        if (match && method === 'POST') {
            const item = announcements.find(a => a.id === Number(match[1]));
            if (item) item.unread = false;
            return ok({unread_count:announcements.filter(a=>a.unread).length});
        }
        if (get && path === '/api/activity-logs') return ok({activities:[
            {description:'Visitor history updated', action:'Visitor Approved', created_at:demoTime(-19)},
            {description:'Sample announcement published', action:'Announcement Created', created_at:demoTime(-130)}
        ]});
        if (get && path === '/api/chat-groups/society') return ok({groups:rooms});
        if (get && path === '/api/chat-groups/join-requests') return ok({requests:initial.role === 'admin' ? joinRequests : []});
        if (method === 'POST' && path === '/api/chat-groups/create' && initial.role === 'admin') {
            if (!String(bag.name || '').trim()) return fail('Enter a chat group name.');
            rooms.push({id:++seq, name:String(bag.name).slice(0,100), access_state:'member'});
            return ok({group_id:seq});
        }
        match = path.match(/^\/api\/chat-groups\/(\d+)\/(messages|send|join-request)$/);
        if (match) {
            const room = rooms.find(r => r.id === Number(match[1]));
            if (!room) return fail('Demo chat group not found.',404);
            if (match[2] === 'join-request' && method === 'POST') {
                room.access_state = 'pending';
                return ok({});
            }
            if (room.access_state !== 'member') return fail('Join this demo group before opening messages.',403);
            if (!messages.has(room.id)) messages.set(room.id,[]);
            if (match[2] === 'messages' && get) return ok({messages:messages.get(room.id)});
            if (match[2] === 'send' && method === 'POST' && typeof bag.message === 'string' && bag.message.trim()) {
                const value = bag.message.trim().slice(0,2000);
                messages.get(room.id).push({id:++seq, sender_id:user.id, sender_name:user.full_name, is_mine:true,
                    message:value, created_at:new Date().toISOString()});
                room.last_message = value;
                return ok({message_id:seq});
            }
        }
        match = path.match(/^\/api\/chat-groups\/(\d+)\/join-requests\/(\d+)\/approve$/);
        if (match && method === 'POST' && initial.role === 'admin') {
            const index = joinRequests.findIndex(r => r.group_id === Number(match[1]) && r.user_id === Number(match[2]));
            if (index > -1) joinRequests.splice(index,1);
            return ok({});
        }
        return undefined;
    }

    window.fetch = async function(input, init = {}) {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
            return fail('Network requests are not available inside the demo.',403);
        }
        let body = init.body;
        if (body === undefined && input instanceof Request && !['GET','HEAD'].includes(method)) body = await input.clone().text();
        if (typeof body === 'string') {
            try { body = JSON.parse(body); }
            catch { return fail('Invalid demo payload.'); }
        }
        const ctx = {method, path:url.pathname, query:url.searchParams, body, state:fixtureState,
            now:new Date().toISOString(), today:day.format(new Date()), respond, fail};
        try {
            const result = (await routes.get(initial.role)?.(ctx)) ?? common(ctx);
            if (result instanceof Response) return result;
            if (result !== undefined) return respond(result);
        } catch (error) {
            console.error('Urvoic demo fixture',ctx.method,ctx.path,error);
            return fail('Could not complete this demo action.',500);
        }
        missing.add(method + ' ' + url.pathname);
        return fail('This action is not available in the sample workspace.',404);
    };

    window.Razorpay = class DemoCheckout {
        constructor(options) { this.options = options; }
        async open() {
            const options = this.options;
            if (!/^demo[_-]/.test(options.order_id || '')) {
                window.urvoicToast('Only local demo payments are supported.', 'error');
                return;
            }
            if (await window.urvoicDialog.confirm({
                title:'Simulate payment?', message:'This is a sample bill. No payment details are collected and no money is charged.',
                confirmLabel:'Simulate payment'
            })) await options.handler({razorpay_order_id:options.order_id, razorpay_payment_id:'demo_payment',
                razorpay_signature:'demo_signature'});
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        const select = document.getElementById('demo-workspace-role');
        select?.addEventListener('change', () => {
            if (/^\/demo_(resident|guard|business|admin)$/.test(select.value)) location.assign(select.value);
        });
        document.getElementById('demo-workspace-reset')?.addEventListener('click', () => location.reload());
    });
})();
