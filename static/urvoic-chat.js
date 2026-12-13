(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const state = {group: null, generation: 0, socket: null, poll: null, pending: null, signature: null, sending: null, joined: false, lastRefresh: 0};
    const clock = new Intl.DateTimeFormat('en-IN', {timeZone:'Asia/Kolkata', hour:'numeric', minute:'2-digit'});
    const day = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', day:'numeric', month:'short', year:'numeric'});
    const node = (tag, css, value) => {
        const element = document.createElement(tag);
        if (css) element.className = css;
        if (value !== undefined) element.textContent = value;
        return element;
    };

    function senderAvatar(item, group, name) {
        const holder = node('span','uc-avatar');
        holder.setAttribute('aria-hidden','true');
        holder.textContent = Array.from(name.trim())[0]?.toUpperCase() || '•';
        const avatarPath = '/api/chat-groups/' + group + '/avatar/' + Number(item.sender_id);
        if (item.avatar_url === avatarPath) {
            const image = node('img');
            image.alt = '';
            image.src = avatarPath;
            image.addEventListener('error', () => image.remove(), {once:true});
            holder.append(image);
        }
        return holder;
    }
    function render(messages, group, {pin = false} = {}) {
        const list = $('chat-messages-container');
        const oldSignature = state.signature;
        const signature = JSON.stringify(messages);
        if (signature === oldSignature) return;
        state.signature = signature;
        const stick = pin || oldSignature === null || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        const priorOffset = list.scrollTop;
        const fragment = document.createDocumentFragment();
        let previousDate = '';
        if (!messages.length) fragment.append(node('p','uc-empty','No messages yet. Say hello to your community.'));
        for (const item of messages) {
            const timestamp = item.created_at ? new Date(item.created_at) : null;
            const validDate = timestamp && !Number.isNaN(timestamp.valueOf());
            const date = validDate ? day.format(timestamp) : '';
            if (date && date !== previousDate) {
                fragment.append(node('p','uc-date',date));
                previousDate = date;
            }
            const mine = item.is_mine === true || (item.is_mine == null && item.sender_id === window.currentUserId);
            const name = item.sender_name || 'Community member';
            const row = node('article',mine ? 'uc-message uc-mine' : 'uc-message');
            const content = node('div','uc-message-content');
            const author = node('strong','uc-sender',mine ? 'You' : name);
            const bubble = node('div','uc-bubble',item.message ?? '');
            content.append(author,bubble);
            if (validDate) {
                const time = node('time','uc-time',clock.format(timestamp));
                time.dateTime = timestamp.toISOString();
                time.title = date + ', ' + clock.format(timestamp) + ' IST';
                content.append(time);
            }
            row.append(senderAvatar(item,group,name),content);
            fragment.append(row);
        }
        list.replaceChildren(fragment);
        list.scrollTop = stick ? list.scrollHeight : priorOffset;
    }
    function feedback(message, error = false) {
        const target = $('urvoic-chat-status');
        target.textContent = message || '';
        target.classList.toggle('uc-error', error);
    }
    async function refresh({pin = false} = {}) {
        const group = state.group;
        const generation = state.generation;
        if (!group) return;
        if (state.pending) {
            if (pin) state.pending.pin = true;
            state.pending.repeat = true;
            return;
        }
        const run = {pin,repeat:false};
        state.pending = run;
        state.lastRefresh = Date.now();
        try {
            const response = await fetch('/api/chat-groups/' + group + '/messages',{cache:'no-store'});
            const result = await response.json();
            if (generation !== state.generation) return;
            if (!response.ok || !result.success) throw new Error(result.message);
            render(Array.isArray(result.messages) ? result.messages : [],group,{pin:run.pin});
            if ($('urvoic-chat-status').dataset.loadError === '1') {
                $('urvoic-chat-status').dataset.loadError = '';
                feedback('');
            }
        } catch (error) {
            if (state.generation !== generation) return;
            $('urvoic-chat-status').dataset.loadError = '1';
            feedback(error.message || 'Could not load messages. Retrying…',true);
            if (state.signature === null) {
                $('chat-messages-container').replaceChildren(node('p','uc-empty','Messages are unavailable for now.'));
            }
        } finally {
            if (state.pending === run) {
                state.pending = null;
                if (run.repeat && generation === state.generation) refresh({pin:run.pin});
            }
        }
    }
    function join() {
        if (!state.group || !state.socket?.connected) return;
        const group = state.group;
        state.joined = false;
        state.socket.timeout(5000).emit('join_chat_group',{group_id:group},(error, answer) => {
            if (group === state.group && !error && answer?.success) state.joined = true;
        });
    }
    function attachSocket(socket) {
        if (!socket || state.socket === socket) return;
        state.socket = socket;
        socket.on('connect', () => { join(); refresh(); });
        socket.on('disconnect', () => { state.joined = false; });
        socket.on('notification', payload => {
            if (['chat_join_request','chat_join_approved'].includes(payload?.type)) {
                window.dispatchEvent(new Event('urvoic:notifications'));
            }
        });
        socket.on('new_message', payload => {
            if (state.group && Number(payload?.group_id) === state.group) refresh();
        });
        if (socket.connected) join();
    }
    function start(groupId, title) {
        const group = Number(groupId);
        if (!Number.isSafeInteger(group) || group <= 0) return;
        if (state.group && state.group !== group) state.socket?.emit('leave_chat_group',{group_id:state.group});
        clearInterval(state.poll);
        state.group = group;
        state.generation++;
        state.pending = null;
        state.signature = null;
        state.sending = null;
        $('chatGroupName').textContent = title || 'Society discussion';
        $('chat-messages-container').replaceChildren(node('p','uc-empty','Loading conversation…'));
        $('chatInput').value = '';
        $('sendChatBtn').disabled = false;
        feedback('');
        join();
        refresh({pin:true});
        state.poll = setInterval(() => {
            if (!document.hidden && Date.now() - state.lastRefresh >= (state.joined ? 24000 : 3000)) refresh();
        }, 3500);
    }
    function stop() {
        if (!state.group) return;
        if (state.socket?.connected) state.socket.emit('leave_chat_group',{group_id:state.group});
        clearInterval(state.poll);
        state.group = null;
        state.joined = false;
        state.generation++;
        state.sending = null;
        state.pending = null;
    }
    async function send() {
        const group = state.group;
        const input = $('chatInput');
        const text = input.value.trim();
        if (!group || !text || state.sending) return;
        const generation = state.generation;
        const run = {};
        state.sending = run;
        $('sendChatBtn').disabled = true;
        feedback('Sending…');
        try {
            const response = await fetch('/api/chat-groups/' + group + '/send',{
                method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message);
            if (generation !== state.generation) return;
            if (input.value.trim() === text) input.value = '';
            feedback('');
            await refresh({pin:true});
        } catch (error) {
            if (generation === state.generation) feedback(error.message || 'Message not sent. Your draft is still here.',true);
        } finally {
            if (state.sending === run) {
                state.sending = null;
                $('sendChatBtn').disabled = false;
            }
        }
    }
    async function json(url, options) {
        const response = await fetch(url, options);
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'This action could not be completed.');
        return data;
    }
    const post = body => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

    function renderRooms(groups) {
        const list = $('chat-groups-list');
        if (!list) return;
        if (!groups.length) {
            list.replaceChildren(node('p','uc-empty','No conversations yet.'));
            return;
        }
        list.replaceChildren(...groups.map(group => {
            const title = group.name || 'Conversation';
            const row = node('article','uc-room-row');
            const glyph = node('span','uc-room-icon',Array.from(title)[0]?.toUpperCase() || '•');
            glyph.setAttribute('aria-hidden','true');
            const details = node('div','uc-room-copy');
            details.append(node('strong','',title));
            const pending = group.access_state === 'pending';
            const locked = pending || group.access_state === 'not_requested';
            const label = locked ? 'Approval required' : (group.last_message || 'Start the conversation.');
            details.append(node('span','uc-room-description',label));
            const action = node('button','uc-room-action',locked ? (pending ? 'Requested' : 'Request to join') : 'Open chat');
            action.type = 'button';
            action.setAttribute('aria-label',action.textContent + ' · ' + title);
            action.disabled = pending || (locked && !group.can_request_join);
            if (!locked) {
                const open = () => window.openChat(title, Number(group.id));
                action.addEventListener('click',open);
            } else if (!pending && group.can_request_join) {
                action.addEventListener('click',async () => {
                    action.disabled = true;
                    try {
                        await json('/api/chat-groups/' + Number(group.id) + '/join-request',post({}));
                        action.textContent = 'Requested';
                        action.setAttribute('aria-label','Requested · ' + title);
                    } catch (error) {
                        action.disabled = false;
                        $('urvoic-chat-overview-status').textContent = error.message;
                    }
                });
            }
            row.append(glyph,details,action);
            return row;
        }));
    }
    async function renderRequests() {
        const list = $('urvoic-join-requests');
        if (!list) return;
        try {
            const result = await json('/api/chat-groups/join-requests');
            const requests = result.requests || [];
            if (!requests.length) {
                list.replaceChildren(node('p','uc-empty','No pending join requests.'));
                return;
            }
            list.replaceChildren(...requests.map(request => {
                const row = node('article','uc-room-row');
                const details = node('div','uc-room-copy');
                details.append(node('strong','',request.user_name),node('span','uc-room-description',request.group_name));
                const action = node('button','uc-room-action','Approve');
                action.type = 'button';
                action.setAttribute('aria-label','Approve ' + request.user_name + ' for ' + request.group_name);
                action.addEventListener('click',async () => {
                    action.disabled = true;
                    try {
                        await json('/api/chat-groups/' + Number(request.group_id) + '/join-requests/' + Number(request.user_id) + '/approve',post({}));
                        $('urvoic-chat-overview-status').textContent = 'Join request approved.';
                        renderRequests();
                    } catch (error) {
                        action.disabled = false;
                        $('urvoic-chat-overview-status').textContent = error.message;
                    }
                });
                row.append(details,action);
                return row;
            }));
        } catch (error) {
            list.replaceChildren(node('p','uc-empty',error.message || 'Requests could not be loaded.'));
        }
    }
    async function loadRooms() {
        const list = $('chat-groups-list');
        if (!list) return;
        const status = $('urvoic-chat-overview-status');
        const admin = Boolean($('urvoic-join-requests'));
        status.textContent = '';
        if (admin) renderRequests();
        try {
            const result = await json('/api/chat-groups/society');
            renderRooms(result.groups || []);
        } catch (error) {
            list.replaceChildren(node('p','uc-empty',error.message || 'Conversations could not be loaded.'));
        }
    }
    function setupRooms() {
        $('urvoic-chat-refresh')?.addEventListener('click',loadRooms);
        const form = $('urvoic-create-group-form');
        const dialog = $('urvoic-create-group');
        $('urvoic-create-open')?.addEventListener('click',() => {
            form.reset();
            $('urvoic-create-status').textContent = '';
            dialog.showModal();
        });
        $('urvoic-create-cancel')?.addEventListener('click',() => dialog.close());
        form?.addEventListener('submit',async event => {
            event.preventDefault();
            const button = form.querySelector('[type="submit"]');
            const fields = new FormData(form);
            const name = String(fields.get('name') || '').trim();
            if (!name) return;
            button.disabled = true;
            try {
                await json('/api/chat-groups/create',post({name,visibility:fields.get('visibility')}));
                dialog.close();
                await loadRooms();
                $('urvoic-chat-overview-status').textContent = 'Group created.';
            } catch (error) {
                $('urvoic-create-status').textContent = error.message;
            } finally { button.disabled = false; }
        });
    }
    function init() {
        const form = $('urvoic-chat-form');
        if (!form || form.dataset.ready) return;
        form.dataset.ready = '1';
        setupRooms();
        form.addEventListener('submit', event => { event.preventDefault(); send(); });
        $('chatInput').addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            send();
        });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
        window.addEventListener('urvoic:notifications', () => {
            if ($('residents-chat-view')?.classList.contains('active-view')) loadRooms();
        });
    }
    window.urvoicChat = {init,start,stop,attachSocket,loadRooms};
})();
