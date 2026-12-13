(() => {
    const pending = [];
    const visible = new Map();
    const ind = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
    });
    window.urvoicTimestamp = value => value && Number.isFinite(Date.parse(value)) ? ind.format(new Date(value)) : '';

    function showQueuedToast() {
        const container = document.getElementById('toastContainer');
        if (!container || visible.size >= 3 || !pending.length) return;
        const notice = pending.shift();
        container.setAttribute('aria-live', 'polite');
        const toast = document.createElement('div');
        toast.className = 'toast ui-toast show ' + notice.type;
        const message = document.createElement('span');
        message.textContent = notice.message;
        const close = document.createElement('button');
        close.type = 'button';
        close.setAttribute('aria-label', 'Dismiss notification');
        close.textContent = '×';
        const dismiss = () => {
            if (!visible.delete(notice.key)) return;
            toast.remove();
            showQueuedToast();
        };
        close.addEventListener('click', dismiss);
        toast.append(message, close);
        container.append(toast);
        visible.set(notice.key, toast);
        setTimeout(dismiss, 4200);
    }

    window.urvoicToast = (message, type = 'info') => {
        const safeType = ['success', 'info', 'error'].includes(type) ? type : 'info';
        if (!message) return;
        const key = safeType + ':' + message;
        if (visible.has(key) || pending.some(item => item.key === key) || pending.length >= 8) return;
        pending.push({key, message: String(message), type: safeType});
        showQueuedToast();
    };

    const PHOTO_UPLOAD_LIMIT = 10 * 1024 * 1024;
    const PHOTO_SERVER_LIMIT = 2 * 1024 * 1024;
    const PHOTO_EDGE = 1600;
    function readPhotoDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Could not read the image. Try selecting it again.'));
            reader.readAsDataURL(blob);
        });
    }

    async function photoMimeType(file) {
        const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
        if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return 'image/png';
        if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
        return null;
    }

    function loadPhoto(url) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('This image could not be opened. Choose a valid JPEG, PNG or WebP.'));
            image.src = url;
        });
    }

    window.readUrvoicPhoto = async file => {
        if (!file) return null;
        if (file.size > PHOTO_UPLOAD_LIMIT) throw new Error('Choose a photo that is 10 MB or smaller.');
        const type = await photoMimeType(file);
        if (!type) throw new Error('Choose a valid JPEG, PNG or WebP photo.');
        const input = file.slice(0, file.size, type);
        const url = URL.createObjectURL(input);
        let canvas;
        try {
            const image = await loadPhoto(url);
            const {naturalWidth: width, naturalHeight: height} = image;
            if (!width || !height) throw new Error('This image has no usable dimensions.');
            if (input.size <= PHOTO_SERVER_LIMIT && width * height <= 12_000_000) return await readPhotoDataUrl(input);

            canvas = document.createElement('canvas');
            const context = canvas.getContext('2d', {alpha: false});
            if (!context || typeof canvas.toBlob !== 'function') throw new Error('This browser can’t compress photos. Try a smaller image.');
            let scale = Math.min(1, PHOTO_EDGE / Math.max(width, height));
            for (let step = 0; step < 4; step++, scale *= .78) {
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                context.fillStyle = '#fff';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                for (const quality of [.9, .78, .64]) {
                    const encoded = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
                    if (encoded?.type === 'image/jpeg' && encoded.size > 0 && encoded.size <= PHOTO_SERVER_LIMIT) {
                        return await readPhotoDataUrl(encoded);
                    }
                }
            }
            throw new Error('Could not compress this photo to 2 MB. Try a different image.');
        } finally {
            URL.revokeObjectURL(url);
            if (canvas) canvas.width = canvas.height = 1;
        }
    };

    window.installUrvoicProfileEdit = () => {
        const fields = {
            Name: 'full_name', 'Owner Name': 'full_name', 'Phone No.': 'phone', Phone: 'phone',
            Bio: 'bio', Gender: 'gender', 'Business Name': 'business_name', 'Service Category': 'business_category',
            'Office / Unit No.': 'business_address', 'Service Timings': 'service_hours'
        };
        const editors = [];
        document.querySelectorAll('[data-field-name]').forEach(item => {
            const field = fields[item.dataset.fieldName];
            const edit = item.querySelector('.btn-edit-toggle');
            const cancel = item.querySelector('.btn-cancel');
            const save = item.querySelector('.btn-save');
            const input = item.querySelector('.profile-edit-input');
            const value = item.querySelector('.profile-detail-value');
            if (!field) {
                if (edit) edit.hidden = true;
                return;
            }
            if (!edit || !cancel || !save || !input || !value || item.dataset.editorReady) return;
            item.dataset.editorReady = 'true';
            const render = content => {
                value.dataset.originalValue = content || '';
                value.textContent = content || 'Not set';
            };
            editors.push([field, render]);
            edit.addEventListener('click', () => {
                input.value = value.dataset.originalValue || '';
                item.classList.add('is-editing');
            });
            cancel.addEventListener('click', () => item.classList.remove('is-editing'));
            save.addEventListener('click', async () => {
                save.disabled = true;
                try {
                    const response = await fetch('/api/profile', {
                        method: 'PUT', headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({field, value: input.value})
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.message);
                    render(result.value);
                    item.classList.remove('is-editing');
                    window.urvoicToast('Profile updated.', 'success');
                    if (typeof window.loadMyProfileData === 'function') window.loadMyProfileData();
                } catch (error) {
                    window.urvoicToast(error.message || 'Could not save your profile.', 'error');
                } finally {
                    save.disabled = false;
                }
            });
        });
        if (editors.length) fetch('/api/current-user').then(response => response.json()).then(({user}) => {
            if (user) editors.forEach(([field, render]) => render(user[field]));
        }).catch(() => {});
    };

    function installPhotoControls() {
        const input = document.querySelector('input[id$="-photo-input"]');
        const remove = document.querySelector('[data-remove-profile-photo]');
        if (!input || !remove) return;
        const role = input.id.replace('-photo-input', '');
        const image = document.getElementById(role + '-profile-pic');
        const placeholder = document.getElementById(role + '-pic-placeholder');
        function render(Photo) {
            remove.hidden = !Photo;
            if (image) {
                if (Photo) image.src = Photo;
                else image.removeAttribute('src');
                image.style.display = Photo ? 'block' : 'none';
            }
            if (placeholder) placeholder.style.display = Photo ? 'none' : '';
        }
        async function change(method, file) {
            input.disabled = true;
            remove.disabled = true;
            try {
                const body = method === 'POST' ? JSON.stringify({photo: await window.readUrvoicPhoto(file)}) : undefined;
                const response = await fetch('/api/profile/photo', {
                    method, body, headers: body ? {'Content-Type': 'application/json'} : undefined
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.message);
                render(result.photo_url);
                window.urvoicToast(result.message, 'success');
            } catch (error) {
                window.urvoicToast(error.message || 'Could not update your photo.', 'error');
            } finally {
                input.value = '';
                input.disabled = false;
                remove.disabled = false;
            }
        }
        remove.hidden = true;
        fetch('/api/current-user').then(response => response.json()).then(result => {
            if (result.user) render(result.user.profile_photo);
        }).catch(() => {});
        input.addEventListener('change', () => { if (input.files[0]) change('POST', input.files[0]); });
        remove.addEventListener('click', () => change('DELETE'));
    }

    function installUrvoicRating() {
        const stars = document.getElementById('urvoic-rating');
        const form = document.getElementById('admin-feedback-form');
        const status = document.getElementById('rating-message') || document.getElementById('admin-feedback-status');
        if ((!stars && !form) || !status) return;

        const buttons = [...(stars?.querySelectorAll('button[data-rating]') || [])];
        const fieldset = form?.querySelector('fieldset');
        const submit = form?.querySelector('button[type="submit"]');
        let saved = null;
        let busy = false;
        let syncing = false;
        const valid = rating => Number.isInteger(rating) && rating >= 1 && rating <= 5;

        function setDisabled(disabled) {
            buttons.forEach(button => { button.disabled = disabled; });
            if (fieldset) fieldset.disabled = disabled;
            if (submit) submit.disabled = disabled;
        }

        function showSaved(rating) {
            saved = rating;
            buttons.forEach(button => {
                const value = Number(button.dataset.rating);
                button.classList.toggle('is-filled', value <= rating);
                button.classList.toggle('is-rated', value <= rating);
                button.setAttribute('aria-pressed', String(value === rating));
            });
            form?.querySelectorAll('input[name="rating"]').forEach(input => {
                input.checked = Number(input.value) === rating;
            });
            setDisabled(true);
            status.textContent = 'You rated Urvoic ' + rating + ' out of 5. Thank you!';
        }

        async function refreshRating() {
            if (busy || syncing || saved !== null) return;
            syncing = true;
            setDisabled(true);
            status.textContent = 'Checking your Urvoic rating…';
            try {
                const response = await fetch('/api/rating', {cache: 'no-store'});
                const result = await response.json();
                if (!response.ok) throw new Error();
                if (valid(result.rating)) showSaved(result.rating);
                else status.textContent = 'You can rate Urvoic once.';
            } catch {
                status.textContent = 'Could not check your rating. You can still try submitting.';
            } finally {
                syncing = false;
                if (saved === null) setDisabled(false);
            }
        }

        async function sendRating(rating) {
            if (busy || syncing || saved !== null || !valid(rating)) return;
            busy = true;
            try {
                const confirmed = await window.urvoicDialog.confirm({
                    title: 'Submit ' + rating + ' out of 5?',
                    message: 'You can rate Urvoic only once per account.',
                    confirmLabel: 'Submit rating'
                });
                if (!confirmed) return;
                setDisabled(true);
                const response = await fetch('/api/rating', {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({rating})
                });
                const result = await response.json();
                if ((response.ok || response.status === 409) && valid(result.rating)) {
                    showSaved(result.rating);
                    status.tabIndex = -1;
                    status.focus();
                } else {
                    throw new Error(result.message);
                }
            } catch (error) {
                status.textContent = error.message || 'Could not submit your rating. Try again.';
            } finally {
                busy = false;
                if (saved === null) setDisabled(false);
            }
        }

        stars?.addEventListener('click', event => {
            const button = event.target.closest('button[data-rating]');
            if (button && stars.contains(button) && !button.disabled) void sendRating(Number(button.dataset.rating));
        });
        form?.addEventListener('submit', event => {
            event.preventDefault();
            if (!submit?.disabled) void sendRating(Number(new FormData(form).get('rating')));
        });
        window.addEventListener('focus', () => { if (saved === null) void refreshRating(); });
        void refreshRating();
    }

    function installNotifications() {
        const panel = document.getElementById('notificationPanel');
        const list = panel?.querySelector('.notification-list[id]');
        if (!list) return;
        const trigger = document.querySelector('.site-header #header-notify-btn, .site-header [aria-label="Notifications"]');
        let loading = null;
        let unread = 0;
        let showingRoleNotice = false;
        const residentDashboard = document.body.classList.contains('workspace--resident');
        const adminDashboard = document.body.classList.contains('workspace--admin');
        const residentAtLoad = residentDashboard && document.body.dataset.accountRole === 'resident';

        async function showRoleNotice(notice) {
            if (!notice || showingRoleNotice || document.querySelector('dialog[open]')) return;
            const key = 'role-notice:' + notice.id;
            if (seenInDocument.has(key)) return;
            showingRoleNotice = true;
            seenInDocument.add(key);
            try {
                if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
                    await window.urvoicDialog.alert({
                        title: notice.title, message: notice.message, confirmLabel: 'Continue to dashboard'
                    });
                } else {
                    window.urvoicToast(notice.title, 'success');
                }
                const reply = await fetch('/api/notifications/' + notice.id + '/read', {method: 'POST'});
                if (!reply.ok) throw new Error();
                await refresh(panel.classList.contains('active'));
            } catch {
                // The saved notification can be seen again on the next visit if acknowledgement failed.
            } finally {
                showingRoleNotice = false;
            }
        }
        const seenInDocument = new Set();
        function setUnread(value) {
            unread = Math.max(0, Number(value) || 0);
            if (!trigger) return;
            trigger.toggleAttribute('data-notifications-unread', unread > 0);
            trigger.setAttribute('aria-label', unread ? `Notifications (${unread} unread)` : 'Notifications');
        }
        function showFirstApproval(notifications) {
            const approval = notifications.find(item => item.type === 'society_application_approved' && !item.is_read);
            if (!approval) return;
            const key = 'urvoic-shown-approval:' + approval.id;
            if (seenInDocument.has(key)) return;
            try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch {}
            seenInDocument.add(key);
            window.urvoicToast(approval.message, 'success');
        }
        async function refresh(renderPanel = false) {
            try {
                if (!loading) {
                    loading = (async () => {
                        const response = await fetch('/api/notifications', {cache: 'no-store'});
                        if (!response.ok) throw new Error();
                        return response.json();
                    })().finally(() => { loading = null; });
                }
                const result = await loading;
                if (residentDashboard && result.role === 'admin' && (residentAtLoad || result.role_change)) {
                    window.location.replace('/dashboard/admin');
                    return;
                }
                if (adminDashboard && result.role === 'resident') {
                    window.location.replace('/dashboard/resident');
                    return;
                }
                setUnread(result.unread_count);
                if ((adminDashboard && result.role === 'admin') || (residentDashboard && result.role === 'resident')) {
                    void showRoleNotice(result.role_change);
                }
                showFirstApproval(result.notifications);
                if (!renderPanel) return;
                const elements = result.notifications.map(item => {
                    const li = document.createElement('li');
                    li.className = 'notification-item notification-entry';
                    li.classList.toggle('notification-entry--unread', !item.is_read);
                    const header = document.createElement('div');
                    header.className = 'notification-entry__header';
                    const title = document.createElement('strong');
                    title.className = 'notification-entry__title';
                    title.textContent = item.title;
                    header.append(title);
                    if (item.created_at && !Number.isNaN(Date.parse(item.created_at))) {
                        const time = document.createElement('time');
                        time.className = 'notification-entry__time';
                        time.dateTime = item.created_at;
                        time.textContent = window.urvoicTimestamp(item.created_at);
                        header.append(time);
                    }
                    const detail = document.createElement('p');
                    detail.className = 'notification-entry__body';
                    if (item.type === 'shift_report') detail.classList.add('notification-entry__body--shift');
                    detail.textContent = item.message;
                    const actions = document.createElement('div');
                    actions.className = 'notification-entry__actions';
                    li.append(header, detail);
                    const chatAlert = ['chat_join_request', 'chat_join_approved'].includes(item.type);
                    const accountRequest = item.type === 'society_application';
                    const businessBill = item.type === 'business_platform_bill';
                    const visitorRequest = item.type === 'visitor_permission' && (residentDashboard || adminDashboard);
                    const proofAlert = (item.type === 'payment_proof_received' && adminDashboard) ||
                        (item.type === 'payment_proof_reviewed' && residentDashboard);
                    const shiftAlert = item.type === 'shift_report' && adminDashboard && Number.isSafeInteger(item.report_id) && item.report_id > 0;
                    const open = shiftAlert && typeof window.showShiftReportsPage === 'function'
                        ? () => window.showShiftReportsPage(item.report_id) : proofAlert && typeof window.showPaymentsPage === 'function'
                        ? window.showPaymentsPage : visitorRequest && typeof window.showVisitorLogPage === 'function'
                        ? () => window.showVisitorLogPage(adminDashboard) : chatAlert && typeof window.showResidentsChatPage === 'function'
                        ? window.showResidentsChatPage
                        : accountRequest && typeof window.showManageMembersPage === 'function'
                            ? () => window.showManageMembersPage(/security guard/i.test(item.message) ? 'guards' : 'residents')
                            : businessBill && typeof window.showBusinessPlatformBills === 'function'
                                ? window.showBusinessPlatformBills : null;
                    if (open) {
                        const linkButton = document.createElement('button');
                        linkButton.type = 'button';
                        linkButton.className = 'btn-secondary notification-open-btn';
                        linkButton.textContent = shiftAlert ? 'View shift report' : proofAlert ? 'Open payments' : visitorRequest ? 'Open visitor requests' : chatAlert ? 'Open chat groups' : businessBill ? 'View platform bills' : 'Review in Members';
                        linkButton.addEventListener('click', () => {
                            panel.classList.remove('active');
                            document.getElementById('notificationOverlay')?.classList.remove('active');
                            open();
                            const current = document.querySelector('.view-section.active-view h1');
                            if (current) { current.tabIndex = -1; current.focus(); }
                        });
                        actions.append(linkButton);
                    }
                    if (!item.is_read) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'btn-secondary';
                        button.textContent = 'Mark as read';
                        button.addEventListener('click', async () => {
                            const hadFocus = document.activeElement === button;
                            button.disabled = true;
                            try {
                                const reply = await fetch('/api/notifications/' + item.id + '/read', {method: 'POST'});
                                if (!reply.ok) throw new Error();
                                const restoreFocus = hadFocus && (document.activeElement === document.body || document.activeElement === button);
                                button.remove();
                                li.classList.remove('notification-entry--unread');
                                if (!actions.children.length) actions.remove();
                                if (restoreFocus && panel.classList.contains('active')) {
                                    const remaining = actions.querySelector('button');
                                    if (remaining) remaining.focus();
                                    else { li.tabIndex = -1; li.focus(); }
                                }
                                setUnread(unread - 1);
                            } catch {
                                button.disabled = false;
                                window.urvoicToast('Could not update the notification.', 'error');
                            }
                        });
                        actions.append(button);
                    }
                    if (actions.children.length) li.append(actions);
                    return li;
                });
                if (!elements.length) {
                    const empty = document.createElement('li');
                    empty.className = 'notification-entry-empty';
                    empty.textContent = 'No notifications yet.';
                    elements.push(empty);
                }
                list.replaceChildren(...elements);
            } catch {
                if (renderPanel) list.textContent = 'Notifications could not load. Reopen to try again.';
            }
        }
        const refreshVisible = () => refresh(panel.classList.contains('active'));
        refreshVisible();
        window.addEventListener('focus', refreshVisible);
        window.addEventListener('urvoic:notifications', refreshVisible);
        if (adminDashboard || residentAtLoad) {
            document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshVisible(); });
            window.setInterval(() => { if (!document.hidden) refreshVisible(); }, 10000);
        }
        new MutationObserver(() => { if (panel.classList.contains('active')) refresh(true); })
            .observe(panel, {attributes: true, attributeFilter: ['class']});
    }

    function installActions() {
        const controls = document.querySelectorAll('a[onclick]:not([href]), a[data-page]:not([href]), .service-card[onclick], .service-card[data-page], .dashboard-card[data-page], .shortcut-card[onclick]');
        controls.forEach(control => {
            control.tabIndex = 0;
            control.setAttribute('role', 'button');
            control.dataset.uiAction = '';
            control.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                control.click();
            });
        });
        const sidebar = document.getElementById('appSidebar');
        const panel = document.getElementById('notificationPanel');
        if (sidebar && panel) for (const [surface, other, overlay] of [
            [sidebar, panel, 'notificationOverlay'], [panel, sidebar, 'sidebarOverlay']
        ]) {
            new MutationObserver(() => {
                if (!surface.classList.contains('active')) return;
                other.classList.remove('active');
                document.getElementById(overlay)?.classList.remove('active');
            }).observe(surface, {attributes: true, attributeFilter: ['class']});
        }
        const modals = [...document.querySelectorAll('.modal-overlay')];
        const modalObserver = new MutationObserver(changes => {
            const opening = changes.filter(change => !change.oldValue?.split(' ').includes('active')
                && change.target.classList.contains('active'));
            const latest = opening.at(-1)?.target;
            if (latest) modals.filter(other => other !== latest).forEach(other => other.classList.remove('active'));
        });
        for (const modal of modals) {
            modalObserver.observe(modal, {attributes: true, attributeOldValue: true, attributeFilter: ['class']});
        }
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            const dialogs = [...document.querySelectorAll('.modal-overlay.active, .modal-overlay.is-active')];
            const latest = dialogs.pop();
            if (latest?.id === 'demoModal' && typeof window.closeDemoPopup === 'function') window.closeDemoPopup();
            else if (latest) latest.classList.remove('active', 'is-active');
            else [sidebar, panel, document.getElementById('sidebarOverlay'), document.getElementById('notificationOverlay')]
                .forEach(element => element?.classList.remove('active'));
        });
    }

    function createAnnouncementFeed() {
        const triggers = document.querySelectorAll('[data-announcement-trigger]');
        const feed = document.querySelector('[data-announcement-feed]');
        if (!triggers.length || !feed) return;
        let revision = 0;

        function setCount(count) {
            for (const trigger of triggers) {
                trigger.querySelector('.announcement-dot').hidden = !count;
                trigger.setAttribute('aria-label', count ? 'Announcements, ' + count + ' unread' : 'Announcements');
            }
        }

        async function requestAnnouncement(path, options) {
            const response = await fetch('/api/announcements' + path, options);
            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.message || 'Could not load announcements.');
            return data;
        }

        async function refreshBadge() {
            const requestRevision = ++revision;
            try {
                const data = await requestAnnouncement('/unread');
                if (requestRevision === revision) setCount(data.unread_count);
            } catch {
                // Keep the previous known badge state during transient failures.
            }
        }

        function makeAnnouncement(item) {
            const card = document.createElement('details');
            card.className = 'notice-card';
            const summary = document.createElement('summary');
            const title = document.createElement('strong');
            title.textContent = item.title;
            const date = document.createElement('time');
            date.dateTime = item.created_at || '';
            date.textContent = window.urvoicTimestamp(item.created_at);
            const unread = document.createElement('span');
            unread.className = 'announcement-dot';
            unread.setAttribute('role', 'img');
            unread.setAttribute('aria-label', 'Unread');
            unread.hidden = !item.unread;
            summary.append(title, date, unread);
            const message = document.createElement('p');
            message.textContent = item.content;
            card.append(summary, message);
            let seen = !item.unread;
            let saving = false;

            card.addEventListener('toggle', async () => {
                if (!card.open || seen || saving) return;
                saving = true;
                try {
                    const result = await requestAnnouncement('/' + item.id + '/seen', {method: 'POST'});
                    seen = true;
                    unread.hidden = true;
                    ++revision;
                    setCount(result.unread_count);
                    refreshBadge();
                } catch {
                    window.urvoicToast('Could not save read status. Reopen the announcement to retry.', 'error');
                } finally {
                    saving = false;
                }
            });
            return card;
        }

        async function open() {
            feed.textContent = 'Loading announcements…';
            try {
                const data = await requestAnnouncement('');
                const cards = data.announcements.map(makeAnnouncement);
                if (cards.length) feed.replaceChildren(...cards);
                else feed.textContent = 'No announcements yet.';
                refreshBadge();
            } catch {
                feed.textContent = 'Could not load announcements. Reopen this page to try again.';
            }
        }

        refreshBadge();
        window.addEventListener('focus', refreshBadge);
        setInterval(() => {
            if (!document.hidden) refreshBadge();
        }, 20000);
        return {open};
    }

    function refreshVisibleVisitorHistory() {
        if (document.hidden || !document.getElementById('visitor-log-view')?.classList.contains('active-view')) return;
        const role = document.body.classList;
        if (role.contains('workspace--resident')) window.loadResidentVisitors?.();
        else if (role.contains('workspace--guard')) window.loadGuardVisitorLog?.();
        else if (role.contains('workspace--admin')) window.loadVisitorLog?.();
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('visitor-log-view')) {
            window.addEventListener('focus', refreshVisibleVisitorHistory);
            window.setInterval(refreshVisibleVisitorHistory, 60000);
        }
        window.urvoicAnnouncements = createAnnouncementFeed();
        installPhotoControls();
        installUrvoicRating();
        installNotifications();
        installActions();
    });
})();

window.openUrvoicCheckout = async (paymentId, description, onPaid) => {
    if (!window.Razorpay) throw new Error('Checkout could not load. Try again shortly.');
    const path = '/api/payments/' + paymentId;
    const response = await fetch(path + '/pay', {method: 'POST'});
    const order = await response.json();
    if (!response.ok) throw new Error(order.message);
    new window.Razorpay({
        key: order.key, amount: order.amount, currency: order.currency, order_id: order.order_id,
        name: 'Urvoic', description,
        handler: async details => {
            try {
                const result = await fetch(path + '/verify', {
                    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(details)
                });
                const status = await result.json();
                if (!result.ok) throw new Error(status.message);
                window.urvoicToast('Payment confirmed.', 'success');
                onPaid();
            } catch (error) {
                window.urvoicToast(error.message || 'Payment is pending verification.', 'error');
            }
        }
    }).open();
};
