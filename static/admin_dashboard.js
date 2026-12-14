// Admin Dashboard JavaScript
let navigationHistory = ['admin-dashboard-view'];
let currentView = 'admin-dashboard-view';

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

document.addEventListener('DOMContentLoaded', () => {
    window.lucide?.createIcons();
    initSidebar();
    initAnnouncementPage();
    initMemberTabs();
    initMaintenancePage();
    initPaymentsPage();
    initProfileEdit();
    initAdminRecords();
    initVisitorLogPage();
    initVisitorPageTabs();
    initLogout();
    initHomeLinkNav();

    initAdminNotifications();
    initBackButtonHandling();
    initPaymentDetailButtons();
    initChatInput();
    initCreateBillForm();
    loadAdminDashboardData();
    loadActivityLogs();
    loadMyProfileData();
});

function initChatInput() {
    window.urvoicChat.init();
    if (typeof io === 'function') {
        const socket = io();
        const refreshNotifications = () => window.dispatchEvent(new Event('urvoic:notifications'));
        socket.on('notification', notice => {
            if (notice?.type === 'shift_report') { refreshNotifications(); return; }
            if (notice?.type !== 'payment_proof_received') return;
            refreshNotifications();
            if (paymentsView?.classList.contains('active-view') &&
                    document.getElementById('payment-detail-view')?.style.display !== 'block' &&
                    !document.querySelector('dialog[open]')) {
                loadPayments();
            }
        });
        socket.on('new_visitor_pending', () => {
            refreshNotifications();
            if (visitorLogView?.classList.contains('active-view')) loadVisitorLog();
        });
        socket.on('visitor_arrived', data => {
            refreshNotifications();
            if (visitorLogView?.classList.contains('active-view')) loadVisitorLog();
            showToast(data?.visitor_name ? `Your visitor ${data.visitor_name} has arrived.` : 'Your visitor has arrived.', 'success');
        });
        socket.on('admin_demotion', refreshNotifications);
        socket.on('connect', refreshNotifications);
        window.urvoicChat.attachSocket(socket);
    }
}

function initBackButtonHandling() {
    history.replaceState({view:'admin-dashboard-view'}, '', location.pathname);
    addEventListener('popstate', ({state}) => {
        if (state?.view === 'individual-chat-view' && state.chatGroupId) openChat(state.chatTitle, state.chatGroupId, true);
        else if (state?.view === 'residents-chat-view') {
            navigateToView(state.view, false);
            window.urvoicChat.loadRooms();
        } else if (state?.view && document.getElementById(state.view)) navigateToView(state.view, false);
    });
}
async function logoutFromAdmin() {
    try {
        const response = await fetch('/api/logout', {method:'POST'});
        if (!response.ok && response.status !== 401) throw new Error();
        location.assign('/');
    } catch { showToast('Could not sign out. Please try again.', 'error'); }
}
function navigateToView(viewId, addToHistory = true) {
    if (viewId !== 'individual-chat-view') window.urvoicChat?.stop();
    const allViews = document.querySelectorAll('.view-section');
    allViews.forEach(view => view.classList.remove('active-view'));
    
    const targetView = document.getElementById(viewId);
    if (targetView) {
        targetView.classList.add('active-view');
        currentView = viewId;
        
        if (addToHistory && viewId !== navigationHistory[navigationHistory.length - 1]) {
            navigationHistory.push(viewId);
            window.history.pushState({ view: viewId }, '', window.location.pathname);
        }
        
        window.scrollTo(0, 0);
        window.lucide?.createIcons();
    }
}

function loadAdminDashboardData() {
    fetch('/api/admin/stats')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const residentCount = document.getElementById('resident-count');
                const pendingRequests = document.getElementById('pending-requests');
                const visitorsCount = document.getElementById('visitors-count');
                const duesCollected = document.getElementById('dues-collected');
                
                if (residentCount) residentCount.textContent = data.residents || 0;
                if (pendingRequests) pendingRequests.textContent = data.pending_requests || 0;
                if (visitorsCount) visitorsCount.textContent = data.visitors_today || 0;
                if (duesCollected) duesCollected.textContent = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(data.dues_collected || 0);
            }
        })
        .catch(err => console.log('Stats loaded with defaults'));
}

function loadActivityLogs() {
    fetch('/api/activity-logs')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.activities) {
                const list = document.querySelector('.activity-list');
                if (list && data.activities.length > 0) {
                    list.innerHTML = data.activities.slice(0, 5).map(act => {
                        const icon = getActivityIcon(act.action);
                        return `<li><i data-lucide="${icon}" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(act.description)}<time class="activity-timestamp">${escapeHtml(window.urvoicTimestamp(act.created_at))}</time></span></li>`;
                    }).join('');
                    window.lucide?.createIcons();
                } else if (list) {
                    list.innerHTML = '<li style="text-align:center;color:#999;">No recent activity</li>';
                }
            }
        })
        .catch(err => console.log('Activity loaded with defaults'));
}

function getActivityIcon(action) {
    const icons = {
        'User Approved': 'user-check',
        'User Denied': 'user-x',
        'Announcement Created': 'megaphone',
        'Maintenance Assigned': 'wrench',
        'Visitor Approved': 'door-open',
        'Payment Received': 'wallet',
        'Login': 'log-in',
        'Signup': 'user-plus'
    };
    return icons[action] || 'activity';
}




function initAdminNotifications() {
    const notifyBtn = document.getElementById('header-notify-btn');
    if (notifyBtn) {
        notifyBtn.addEventListener('click', () => {
            const panel = document.getElementById('notificationPanel');
            const overlay = document.getElementById('notificationOverlay');
            if (panel) panel.classList.toggle('active');
            if (overlay) overlay.classList.toggle('active');
        });
    }
}

function addAdminActivity(text) {
    const list = document.querySelector('.activity-list');
    if (!list) return;
    const time = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const li = document.createElement('li');
    li.innerHTML = `<i data-lucide="check-circle" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(text)}</span><span class="activity-timestamp">${escapeHtml(time)}</span>`;
    list.insertBefore(li, list.firstChild);
    lucide.createIcons({nodes: [li.querySelector('i')]});
}

function addAdminNotification(title, message) {
    const list = document.getElementById('admin-notification-list');
    if (!list) return;
    const li = document.createElement('li');
    li.style.cssText = 'padding: 12px; border-bottom: 1px solid var(--glass); cursor: pointer;';
    li.innerHTML = `<strong>${escapeHtml(title)}</strong><br><small style="color: var(--muted);">${escapeHtml(message)}</small>`;
    list.insertBefore(li, list.firstChild);
}

function initHomeLinkNav() {
    const brandLink = document.querySelector('.brand');
    if (brandLink) {
        brandLink.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showAdminDashboardPage();
        });
    }
}

function initLogout() {
    const logoutBtn = document.querySelector('.btn-logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            logoutFromAdmin();
        });
    }
}


// --- Toast Notification Function ---
function showToast(message, type) {
    window.urvoicToast(message, type);
}



function initSidebar() {
    const hamburgerBtn = document.getElementById('hamburger-btn');
    const sidebar = document.getElementById('sidebar-nav');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    const notificationPanel = document.getElementById('notificationPanel');
    const notificationOverlay = document.getElementById('notificationOverlay');

    function closeAllPanels() {
        if (sidebar) sidebar.classList.remove('is-open');
        if (hamburgerBtn) hamburgerBtn.classList.remove('is-active'); 
        if (sidebarOverlay) sidebarOverlay.classList.remove('active');
        if (notificationPanel) notificationPanel.classList.remove('active');
        if (notificationOverlay) notificationOverlay.classList.remove('active');
    }

    if (hamburgerBtn) {
        hamburgerBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = sidebar.classList.contains('is-open');
            closeAllPanels();
            if (!isOpen) {
                sidebar.classList.add('is-open');
                sidebarOverlay.classList.add('active');
                hamburgerBtn.classList.add('is-active');
            }
        });
    }
    if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeAllPanels); 
    if (notificationOverlay) notificationOverlay.addEventListener('click', closeAllPanels);
    if (sidebar) {
        sidebar.querySelectorAll('.btn-sidebar').forEach(btn => {
            btn.addEventListener('click', closeAllPanels);
        });
    }
}

function toggleNotifications() {
    const notificationPanel = document.getElementById('notificationPanel');
    const notificationOverlay = document.getElementById('notificationOverlay');
    if (!notificationPanel || !notificationOverlay) return;
    const isOpen = notificationPanel.classList.contains('active');
    document.getElementById('sidebar-nav')?.classList.remove('is-open');
    document.getElementById('sidebar-overlay')?.classList.remove('active');
    document.getElementById('hamburger-btn')?.classList.remove('is-active');
    if (isOpen) {
        notificationPanel.classList.remove('active');
        notificationOverlay.classList.remove('active');
    } else {
        notificationPanel.classList.add('active');
        notificationOverlay.classList.add('active');
    }
}

function initAnnouncementPage() {
    const showFormBtn = document.getElementById('show-form-btn');
    const cancelBtn = document.getElementById('cancel-announcement-btn');
    const form = document.getElementById('create-announcement-form');
    const pastSection = document.getElementById('past-announcements-section');
    if (!showFormBtn || !cancelBtn || !form || !pastSection) return;
    const createBtnRow = document.getElementById('create-announcement-row-id');

    showFormBtn.addEventListener('click', () => {
        form.style.display = 'block';
        showFormBtn.style.display = 'none'; 
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    
    cancelBtn.addEventListener('click', () => {
        form.style.display = 'none';
        showFormBtn.style.display = 'inline-flex'; 
    });
}

function initMemberTabs() {
    const toggle = document.getElementById('member-toggle');
    if (!toggle) return;
    const buttons = toggle.querySelectorAll('.toggle-btn');
    const contents = document.querySelectorAll('#manage-members-view .tab-content');

    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const targetId = btn.dataset.target;
            contents.forEach(content => {
                content.classList.toggle('active', content.id === targetId);
            });
        });
    });
}

// --- NEW: Visitor Page Tabs Logic ---
function initVisitorPageTabs() {
    const toggle = document.getElementById('visitorToggle');
    if (!toggle) return;
    const buttons = toggle.querySelectorAll('.toggle-btn');
    const contents = document.querySelectorAll('#visitor-log-view .visitor-form-content');

    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const targetId = btn.dataset.target;
            contents.forEach(content => {
                content.classList.toggle('active', content.id === targetId);
            });
        });
    });
}

function initMaintenancePage() {
    const filterToggle = document.getElementById('maintenance-filter-toggle');
    const table = document.getElementById('maintenance-table');
    if (!filterToggle || !table) return;
    
    const filterBtns = filterToggle.querySelectorAll('.filter-btn');

    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            filterBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            applyMaintenanceFilter();
        });
    });
}

function applyMaintenanceFilter() {
    const filterToggle = document.getElementById('maintenance-filter-toggle');
    const table = document.getElementById('maintenance-table');
    if (!filterToggle || !table) return;
    
    const activeBtn = filterToggle.querySelector('.filter-btn.active');
    const filter = activeBtn ? activeBtn.dataset.filter : 'all';
    const tableRows = table.querySelectorAll('tbody tr');
    
    tableRows.forEach(row => {
        if (!row.dataset.status) return;
        row.style.display = (filter === 'all' || row.dataset.status === filter) ? '' : 'none';
    });
}

let currentPayingResident = null;
function initPaymentsPage() {
    const detailView = document.getElementById('payment-detail-view');
    const summaryListContainer = document.getElementById('payment-summary-list-container');
    if (!detailView || !summaryListContainer) return;
    
    summaryListContainer.querySelectorAll('.payment-summary-item').forEach(item => {
        item.addEventListener('click', () => {
            const flat = item.dataset.flat;
            const resident = item.dataset.resident;
            const amount = item.dataset.amount;
            const month = item.dataset.month;
            const status = item.dataset.status;
            const date = item.dataset.date;
            currentPayingResident = item;
            
            document.getElementById('detail-flat').innerText = flat;
            document.getElementById('detail-resident').innerText = resident;
            document.getElementById('detail-amount').innerText = amount;
            document.getElementById('detail-month').innerText = month;
            document.getElementById('detail-status').innerText = status;
            document.getElementById('detail-date').innerText = date;
            
            const reminderBtn = document.getElementById('btn-send-reminder');
            const paidBtn = document.getElementById('btn-mark-paid');
            
            if (status === 'Pending') {
                reminderBtn.style.display = 'flex';
                paidBtn.style.display = 'flex';
                document.getElementById('payment-detail-view').style.borderColor = 'var(--pending-red)';
            } else {
                reminderBtn.style.display = 'none';
                paidBtn.style.display = 'none';
                document.getElementById('payment-detail-view').style.borderColor = 'var(--brand)';
            }

            detailView.style.display = 'block';
            summaryListContainer.before(detailView);
            detailView.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });
    
    document.getElementById('cancel-payment-detail-btn').addEventListener('click', () => {
        detailView.style.display = 'none';
        currentPayingResident = null;
    });

    document.getElementById('btn-send-reminder').addEventListener('click', () => {
        const residentName = document.getElementById('detail-resident').innerText;
        showToast(`Reminder sent to ${residentName}!`, 'success');
    });
    
    document.getElementById('btn-mark-paid').addEventListener('click', () => {
        const residentName = document.getElementById('detail-resident').innerText;
        openMarkPaidModal(residentName);
    });
}

function initVisitorLogPage() {
    loadVisitorLog();
}

// --- UPDATED: Profile Edit Logic to handle Dropdowns/Multiple Inputs ---
function initProfileEdit() {
    window.installUrvoicProfileEdit();
}

const assignModal = document.getElementById('assign-modal');
const markPaidModal = document.getElementById('mark-paid-modal');
const assignWorkModal = document.getElementById('assign-work-modal');
let currentAssignRequestId = null;

function openAssignModal(requestId, currentAssignee) {
    if (!assignModal) return;
    currentAssignRequestId = requestId;
    
    fetch('/api/businesses')
        .then(res => res.json())
        .then(data => {
            const select = document.getElementById('assign-staff');
            if (select && data.success) {
                select.innerHTML = '<option value="">Unassigned</option>';
                (data.businesses || []).forEach(b => {
                    const selected = (currentAssignee && currentAssignee == b.id) ? 'selected' : '';
                    select.innerHTML += `<option value="${Number(b.id)}" ${selected}>${escapeHtml(b.business_name)} (${escapeHtml(b.business_category || 'Service')})</option>`;
                });
            }
            assignModal.classList.add('active');
        })
        .catch(err => {
            console.log('Error loading businesses');
            assignModal.classList.add('active');
        });
}
if (assignModal) {
    document.getElementById('save-assign-btn').addEventListener('click', () => {
        const selectedBusinessId = document.getElementById('assign-staff').value;
        if (!currentAssignRequestId) {
            assignModal.classList.remove('active');
            return;
        }
        
        fetch(`/api/maintenance-requests/${currentAssignRequestId}/assign`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ business_id: selectedBusinessId || null })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Business Assigned!', 'success');
                loadMaintenanceRequests();
            } else {
                showToast(data.message || 'Failed to assign business', 'error');
            }
            assignModal.classList.remove('active');
            currentAssignRequestId = null;
        })
        .catch(err => {
            showToast('Error assigning business', 'error');
            assignModal.classList.remove('active');
            currentAssignRequestId = null;
        });
    });
    document.getElementById('cancel-assign-btn').addEventListener('click', () => {
        assignModal.classList.remove('active');
        currentAssignRequestId = null;
    });
}

function openMarkPaidModal(residentName) {
    if (!markPaidModal) return;
    markPaidModal.classList.add('active');
}
if (markPaidModal) {
    document.getElementById('save-paid-btn').addEventListener('click', () => {
        markPaidModal.classList.remove('active');
        showToast('Payment marked as PAID!', 'success');
        if (currentPayingResident) {
            currentPayingResident.querySelector('.payment-status-badge').className = 'payment-status-badge paid';
            currentPayingResident.querySelector('.payment-status-badge').innerText = 'Paid';
        }
        document.getElementById('cancel-payment-detail-btn').click();
    });
    document.getElementById('cancel-paid-btn').addEventListener('click', () => {
        markPaidModal.classList.remove('active');
    });
}

async function adminRequest(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message);
    return data;
}
async function openAssignWorkModal(serviceName, businessId, preselectedId = null) {
    if (!assignWorkModal || !Number.isInteger(businessId)) return;
    const select = document.getElementById('assign-work-request');
    const status = document.getElementById('assign-work-status');
    const save = document.getElementById('save-assign-work-btn');
    const create = document.getElementById('create-from-assign-work-btn');
    document.getElementById('assign-work-service-name').textContent = serviceName;
    assignWorkModal.dataset.businessId = String(businessId);
    assignWorkModal.classList.add('active');
    select.replaceChildren(new Option('Choose a request', ''));
    save.disabled = true;
    create.hidden = true;
    status.textContent = 'Loading open maintenance requests…';
    try {
        const data = await adminRequest('/api/maintenance-requests?type=public&status=pending');
        if (assignWorkModal.dataset.businessId !== String(businessId)) return;
        const tasks = data.requests.filter(item => !item.assigned_business_id);
        for (const item of tasks) select.add(new Option(item.title, String(item.id)));
        create.hidden = false;
        if (preselectedId && tasks.some(item => item.id === preselectedId)) {
            select.value = String(preselectedId);
            save.disabled = false;
            status.textContent = 'Request created. Choose Assign to send it to this provider.';
            select.focus();
        } else {
            status.textContent = tasks.length ? '' : 'No open, unassigned society requests. Create one here to continue.';
        }
    } catch (error) {
        if (assignWorkModal.dataset.businessId === String(businessId)) {
            status.textContent = error.message || 'Unable to load maintenance requests.';
        }
    }
}

if (assignWorkModal) {
    const select = document.getElementById('assign-work-request');
    const save = document.getElementById('save-assign-work-btn');
    select.addEventListener('change', () => { save.disabled = !select.value; });
    save.addEventListener('click', async () => {
        const id = Number(select.value), business = Number(assignWorkModal.dataset.businessId);
        if (!id || !business || save.disabled) return;
        save.disabled = true;
        const status = document.getElementById('assign-work-status');
        status.textContent = 'Assigning request…';
        try {
            await adminRequest('/api/maintenance-requests/' + id + '/assign', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({business_id:business})});
            assignWorkModal.classList.remove('active');
            showToast('Maintenance request assigned.', 'success');
            loadMaintenanceRequests();
        } catch (error) { status.textContent = error.message || 'Could not assign the request.'; save.disabled = false; }
    });
    document.getElementById('create-from-assign-work-btn').addEventListener('click', () => {
        const businessId = Number(assignWorkModal.dataset.businessId);
        const name = document.getElementById('assign-work-service-name').textContent;
        if (!businessId) return;
        assignWorkModal.classList.remove('active');
        delete assignWorkModal.dataset.businessId;
        openAdminMaintenanceComposer({businessId, name});
    });
    document.getElementById('cancel-assign-work-btn').addEventListener('click', () => {
        assignWorkModal.classList.remove('active');
        delete assignWorkModal.dataset.businessId;
    });
}
function focusSearch() {
    showAdminDashboardPage();
    const searchInput = document.getElementById('heroSearchInput');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => { searchInput.focus(); }, 300);
}

function handleSearch() {
    const searchInput = document.getElementById('heroSearchInput');
    const query = searchInput.value.toLowerCase().trim();
    
    if (query.includes('maintenance')) { showMaintenancePage(); } 
    else if (query.includes('member') || query.includes('resident')) { showManageMembersPage(); } 
    else if (query.includes('visitor')) { showVisitorLogPage(); } 
    else if (query.includes('payment')) { showPaymentsPage(); } 
    else if (query.includes('announcement')) { showAnnouncementPage(); } 
    else if (query.includes('chat')) { showResidentsChatPage(); } 
    else if (/shift|handover/.test(query)) { showShiftReportsPage(); }
    else if (query.includes('guard')) { showManageMembersPage('guards'); }
    else if (/business|service|provider/.test(query)) { showManageMembersPage('services'); }
    else if (query.includes('profile')) { showMyProfilePage(); }
    else { showToast('No workspace page matches that search.', 'info'); }
}

const allViews = document.querySelectorAll('.view-section');
const adminDashboardView = document.getElementById('admin-dashboard-view');
const announcementView = document.getElementById('announcement-view');
const manageMembersView = document.getElementById('manage-members-view');
const maintenanceView = document.getElementById('maintenance-view');
const visitorLogView = document.getElementById('visitor-log-view');
const paymentsView = document.getElementById('payments-view');
const residentsChatView = document.getElementById('residents-chat-view');
const individualChatView = document.getElementById('individual-chat-view'); 
const myProfileView = document.getElementById('my-profile-view');

function hideAllViews() {
    allViews.forEach(view => view.classList.remove('active-view'));
}

function showAdminDashboardPage() { 
    navigateToView('admin-dashboard-view');
    loadAdminDashboardData();
    loadActivityLogs();
}

function showAnnouncementPage() { 
    navigateToView('announcement-view');
    loadAnnouncements();
}

function showManageMembersPage(tabName = 'residents') { 
    navigateToView('manage-members-view');
    const toggle = document.getElementById('member-toggle');
    const targetBtn = toggle.querySelector(`.toggle-btn[data-target="${tabName}-content"]`);
    if (targetBtn) targetBtn.click();
    loadPendingMembers();
    loadApprovedMembers();
}

async function loadPendingMembers() {
    const results = await Promise.allSettled(['/api/admin/approval-requests','/api/admin/residents/pending','/api/admin/guards/pending'].map(path => adminRequest(path)));
    const joins = results[0].value?.requests || [], residents = results[1].value?.pending_residents || [], guards = results[2].value?.pending_guards || [];
    const ids = new Set([...residents,...guards].map(member => Number(member.id)));
    const lists = [['approval-requests-list',displayApprovalRequests,joins.filter(join => !ids.has(Number(join.requester_id)))],['pending-residents-list',displayPendingResidents,residents],['pending-guards-list',displayPendingGuards,guards]];
    lists.forEach(([target,render,values],i) => {
        if (results[i].status === 'fulfilled') render(values);
        else document.getElementById(target).textContent = 'Could not load requests. Reopen Members to retry.';
    });
}
function loadApprovedMembers() {
    fetch('/api/admin/residents/all')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayApprovedResidents(data.residents || []);
            }
        })
        .catch(err => console.log('Error loading residents'));
    
    fetch('/api/admin/guards/all')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayApprovedGuards(data.guards || []);
            }
        })
        .catch(err => console.log('Error loading guards'));
    
    fetch('/api/businesses')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayApprovedBusinesses(data.businesses || []);
            }
        })
        .catch(err => console.log('Error loading approved businesses'));
}

function displayPendingResidents(residents) {
    const container = document.getElementById('pending-residents-list');
    if (!container) return;
    
    if (residents.length === 0) {
        container.innerHTML = '<p class="member-empty">No pending resident requests.</p>';
        return;
    }
    
    container.innerHTML = residents.map(r => {
        const rName = r.full_name || 'Resident';
        return `
        <div class="member-card" data-user-id="${Number(r.id)}">
            <div class="member-info">
                <div class="member-avatar">${escapeHtml(rName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="member-name">${escapeHtml(rName)}</div>
                    <div class="member-flat">Flat ${escapeHtml(r.flat_number || 'N/A')} | ${escapeHtml(r.phone)}</div>
                </div>
            </div>
            <div class="member-actions">
                <button class="btn-approve" onclick="approveResident(${Number(r.id)})"><i data-lucide="check"></i> Accept</button>
                <button class="btn-reject" onclick="rejectResident(${Number(r.id)})"><i data-lucide="x"></i> Reject</button>
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
}

function displayPendingGuards(guards) {
    const container = document.getElementById('pending-guards-list');
    if (!container) return;
    
    if (guards.length === 0) {
        container.innerHTML = '<p class="member-empty">No pending guard requests.</p>';
        return;
    }
    
    container.innerHTML = guards.map(g => {
        const gName = g.full_name || 'Guard';
        return `
        <div class="member-card" data-user-id="${Number(g.id)}">
            <div class="member-info">
                <div class="member-avatar">${escapeHtml(gName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="member-name">${escapeHtml(gName)}</div>
                    <div class="member-phone">${escapeHtml(g.phone)}</div>
                </div>
            </div>
            <div class="member-actions">
                <button class="btn-approve" onclick="approveGuard(${Number(g.id)})"><i data-lucide="check"></i> Accept</button>
                <button class="btn-reject" onclick="rejectGuard(${Number(g.id)})"><i data-lucide="x"></i> Reject</button>
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
}

function displayApprovalRequests(requests) {
    const container = document.getElementById('approval-requests-list');
    if (!container) return;
    
    if (requests.length === 0) {
        container.innerHTML = '<p class="member-empty">No pending join requests.</p>';
        return;
    }
    
    container.innerHTML = requests.map(req => {
        const reqName = req.requester_name || 'User';
        return `
        <div class="member-card" data-request-id="${Number(req.id)}">
            <div class="member-info">
                <div class="member-avatar">${escapeHtml(reqName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="member-name">${escapeHtml(reqName)}</div>
                    <div class="member-detail">${escapeHtml(req.requester_email)} | ${escapeHtml(req.user_type)}</div>
                </div>
            </div>
            <div class="member-actions">
                <button class="btn-approve" onclick="approveJoinRequest(${Number(req.id)})"><i data-lucide="check"></i> Accept</button>
                <button class="btn-reject" onclick="rejectJoinRequest(${Number(req.id)})"><i data-lucide="x"></i> Reject</button>
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
}

function displayApprovedResidents(residents) {
    const container = document.getElementById('approved-residents-list');
    if (!container) return;
    
    const filteredResidents = residents.filter(r => r.user_type === 'resident' && r.role !== 'guard');
    
    if (filteredResidents.length === 0) {
        container.innerHTML = '<p class="member-empty">No residents yet.</p>';
        return;
    }
    
    container.innerHTML = filteredResidents.map(r => {
        const rName = r.full_name || 'Resident';
        return `
        <div class="member-card">
            <div class="member-info">
                <div class="member-avatar">${escapeHtml(rName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="member-name">${escapeHtml(rName)}${r.role === 'admin' ? ' <span class="badge-admin">Admin</span>' : ''}</div>
                    <div class="member-flat">Flat ${escapeHtml(r.flat_number || 'N/A')} | ${escapeHtml(r.phone)}</div>
                </div>
            </div>
            <div class="member-actions">
                ${r.role !== 'admin' ? `<button type="button" class="btn-secondary" onclick="promoteResident(${Number(r.id)})">Promote to admin</button>` : (r.is_main_admin || Number(r.id) === Number(window.currentUserId) ? '' : `<button type="button" class="btn-secondary" onclick="demoteAdmin(${Number(r.id)})">Demote to resident</button>`)}
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
}

function displayApprovedGuards(guards) {
    const container = document.getElementById('approved-guards-list');
    if (!container) return;
    
    if (guards.length === 0) {
        container.innerHTML = '<p class="member-empty">No guards yet.</p>';
        return;
    }
    
    container.innerHTML = guards.map(g => {
        const gName = g.full_name || 'Guard';
        return `
        <div class="member-card">
            <div class="member-info">
                <div class="member-avatar">${escapeHtml(gName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="member-name">${escapeHtml(gName)}</div>
                    <div class="member-phone">${escapeHtml(g.phone)}</div>
                </div>
            </div>
        </div>
    `;}).join('');
}

function approveResident(userId) {
    fetch('/api/admin/residents/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(data.message || 'Resident approved!', 'success');
            loadPendingMembers();
            loadApprovedMembers();
        } else {
            showToast(data.message || 'Failed to approve resident', 'error');
        }
    })
    .catch(err => showToast('Error approving resident', 'error'));
}

async function rejectResident(userId) {
    if (!await window.urvoicDialog.confirm({"title": "Reject resident request?", "message": "This application will be removed. The resident would need to apply again.", "confirmLabel": "Reject request", "destructive": true})) return;
    
    fetch('/api/admin/residents/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Resident request rejected', 'success');
            loadPendingMembers();
        } else {
            showToast(data.message || 'Failed to reject resident', 'error');
        }
    })
    .catch(err => showToast('Error rejecting resident', 'error'));
}

function approveGuard(userId) {
    fetch('/api/admin/guards/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(data.message || 'Guard approved!', 'success');
            loadPendingMembers();
            loadApprovedMembers();
        } else {
            showToast(data.message || 'Failed to approve guard', 'error');
        }
    })
    .catch(err => showToast('Error approving guard', 'error'));
}

async function rejectGuard(userId) {
    if (!await window.urvoicDialog.confirm({"title": "Reject guard request?", "message": "This application will be removed. The guard would need to apply again.", "confirmLabel": "Reject request", "destructive": true})) return;
    
    fetch('/api/admin/guards/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Guard request rejected', 'success');
            loadPendingMembers();
        } else {
            showToast(data.message || 'Failed to reject guard', 'error');
        }
    })
    .catch(err => showToast('Error rejecting guard', 'error'));
}

function approveJoinRequest(requestId) {
    fetch('/api/admin/approve-join-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(data.message || 'Join request approved!', 'success');
            loadPendingMembers();
            loadApprovedMembers();
        } else {
            showToast(data.message || 'Failed to approve request', 'error');
        }
    })
    .catch(err => showToast('Error approving request', 'error'));
}

async function rejectJoinRequest(requestId) {
    if (!await window.urvoicDialog.confirm({"title": "Reject join request?", "message": "The applicant will not receive access to your society.", "confirmLabel": "Reject request", "destructive": true})) return;
    
    fetch('/api/admin/reject-join-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Join request rejected!', 'success');
            loadPendingMembers();
        } else {
            showToast(data.message || 'Failed to reject request', 'error');
        }
    })
    .catch(err => showToast('Error rejecting request', 'error'));
}

async function promoteResident(userId) {
    if (!await window.urvoicDialog.confirm({"title": "Make this resident an admin?", "message": "They will receive permissions to manage this society.", "confirmLabel": "Make admin", "destructive": false})) return;
    
    fetch('/api/admin/promote-resident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Resident promoted to Admin!', 'success');
            loadApprovedMembers();
        } else {
            showToast(data.message || 'Failed to promote resident', 'error');
        }
    })
    .catch(err => showToast('Error promoting resident', 'error'));
}

async function demoteAdmin(userId) {
    if (!await window.urvoicDialog.confirm({"title": "Remove admin access?", "message": "They will keep resident access, but lose their society admin permissions.", "confirmLabel": "Remove admin access", "destructive": true})) return;
    
    fetch('/api/admin/demote-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Admin demoted to Resident!', 'success');
            loadApprovedMembers();
        } else {
            showToast(data.message || 'Failed to demote admin', 'error');
        }
    })
    .catch(err => showToast('Error demoting admin', 'error'));
}

function loadAnnouncements() {
    fetch('/api/announcements')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayAnnouncements(data.announcements || []);
            }
        })
        .catch(err => console.log('Error loading announcements'));
}

function displayAnnouncements(announcements) {
    const container = document.getElementById('past-announcements-list');
    if (!container) return;
    
    if (announcements.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No announcements yet</p>';
        return;
    }
    
    container.innerHTML = announcements.map(a => {
        const date = new Date(a.created_at);
        const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        return `
            <div class="announcement-card" data-id="${Number(a.id)}">
                <div class="announcement-header">
                    <h4>${escapeHtml(a.title)}</h4>
                    <div class="announcement-actions">
                        <button type="button" class="admin-icon-action" aria-label="Edit announcement" title="Edit announcement" onclick="editAnnouncement(${Number(a.id)})"><i data-lucide="pencil"></i></button>
                        <button type="button" class="admin-icon-action admin-icon-action--danger" aria-label="Delete announcement" title="Delete announcement" onclick="deleteAnnouncement(${Number(a.id)})"><i data-lucide="trash-2"></i></button>
                    </div>
                </div>
                <p class="announcement-content">${escapeHtml(a.content)}</p>
                <span class="announcement-date">${escapeHtml(dateStr)}</span>
            </div>
        `;
    }).join('');
    window.lucide?.createIcons();
}

function editAnnouncement(id) {
    const card = document.querySelector(`.announcement-card[data-id="${id}"]`);
    if (!card) return;
    
    const title = card.querySelector('h4').textContent;
    const content = card.querySelector('.announcement-content').textContent;
    
    document.getElementById('ann-title').value = title;
    document.getElementById('ann-desc').value = content;
    document.getElementById('create-announcement-form').style.display = 'block';
    document.getElementById('create-announcement-form').dataset.editId = id;
}

async function deleteAnnouncement(id) {
    if (!await window.urvoicDialog.confirm({"title": "Delete announcement?", "message": "This notice will be removed from your society’s announcements.", "confirmLabel": "Delete announcement", "destructive": true})) return;
    
    fetch(`/api/announcements/${id}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Announcement deleted', 'success');
                loadAnnouncements();
            } else {
                showToast(data.message || 'Failed to delete', 'error');
            }
        })
        .catch(err => showToast('Error deleting announcement', 'error'));
}
const maintenanceComposer = document.getElementById('admin-maintenance-compose');
const maintenanceComposerOpen = document.getElementById('open-admin-maintenance-compose');
const maintenanceComposerCancel = document.getElementById('cancel-admin-maintenance-compose');
const maintenanceComposerStatus = document.getElementById('admin-maintenance-create-status');
const maintenanceComposerScope = document.getElementById('admin-maintenance-scope');
const maintenanceComposerSubmit = maintenanceComposer.querySelector('button[type="submit"]');
const maintenanceDefaultScope = maintenanceComposerScope.textContent;
let maintenanceTargetProvider = null;

function openAdminMaintenanceComposer(provider = null) {
    if (maintenanceComposerSubmit.disabled) return;
    showMaintenancePage();
    maintenanceTargetProvider = provider;
    maintenanceComposerScope.textContent = maintenanceDefaultScope + (provider
        ? ' After saving, you can review the assignment to ' + provider.name + '.' : '');
    maintenanceComposer.hidden = false;
    maintenanceComposerOpen.setAttribute('aria-expanded', 'true');
    maintenanceComposerStatus.textContent = '';
    maintenanceComposer.elements.title.focus();
}
function closeAdminMaintenanceComposer() {
    maintenanceComposer.hidden = true;
    maintenanceComposer.reset();
    maintenanceComposerOpen.setAttribute('aria-expanded', 'false');
    maintenanceComposerStatus.textContent = '';
    maintenanceTargetProvider = null;
    maintenanceComposerOpen.focus();
}
maintenanceComposerOpen.addEventListener('click', () => openAdminMaintenanceComposer());
maintenanceComposerCancel.addEventListener('click', () => {
    const provider = maintenanceTargetProvider;
    closeAdminMaintenanceComposer();
    if (provider) openAssignWorkModal(provider.name, provider.businessId);
});
maintenanceComposer.addEventListener('submit', async event => {
    event.preventDefault();
    if (maintenanceComposerSubmit.disabled) return;
    const title = maintenanceComposer.elements.title.value.trim();
    const description = maintenanceComposer.elements.description.value.trim();
    if (!title || !description) {
        maintenanceComposerStatus.textContent = 'Enter a work title and describe what needs to be done.';
        maintenanceComposer.elements[title ? 'description' : 'title'].focus();
        return;
    }
    const provider = maintenanceTargetProvider;
    maintenanceComposerSubmit.disabled = true;
    maintenanceComposerCancel.disabled = true;
    maintenanceComposerStatus.textContent = 'Saving the request…';
    try {
        const data = await adminRequest('/api/maintenance-requests', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title, description, request_type: 'public', is_public: true})
        });
        closeAdminMaintenanceComposer();
        showToast('Maintenance request created.', 'success');
        showMaintenancePage();
        if (provider) await openAssignWorkModal(provider.name, provider.businessId, data.request_id);
    } catch (error) {
        maintenanceComposerStatus.textContent = error.message || 'Could not save the request. Try again.';
    } finally {
        maintenanceComposerSubmit.disabled = false;
        maintenanceComposerCancel.disabled = false;
    }
});

function showMaintenancePage(filterName = 'pending') { 
    navigateToView('maintenance-view');
    const filterToggle = document.getElementById('maintenance-filter-toggle');
    const targetBtn = filterToggle.querySelector(`.filter-btn[data-filter="${filterName}"]`);
    if(targetBtn) targetBtn.click();
    loadMaintenanceRequests();
}

function showVisitorLogPage(pending = false) {
    navigateToView('visitor-log-view');
    if (pending === true) document.querySelector('#visitorToggle [data-target="pending-requests-list"]')?.click();
    loadVisitorLog();
}

let shiftReportRequest = 0;

function shiftDuration(minutes) {
    if (!Number.isInteger(minutes) || minutes < 0) return 'Not available';
    const hours = Math.floor(minutes / 60), remainder = minutes % 60;
    return [hours && `${hours}h`, (remainder || !hours) && `${remainder}m`].filter(Boolean).join(' ');
}

async function showShiftReportsPage(reportId = null) {
    const id = Number(reportId);
    const detailMode = Number.isSafeInteger(id) && id > 0;
    const request = ++shiftReportRequest;
    navigateToView('admin-shift-reports-view');
    const status = document.getElementById('shift-reports-status');
    const list = document.getElementById('admin-shift-reports-list');
    document.getElementById('shift-reports-back').hidden = !detailMode;
    document.getElementById('shift-reports-heading').textContent = detailMode ? 'Shift report details' : 'Recent reports';
    status.textContent = detailMode ? 'Loading shift report…' : 'Loading shift reports…';
    list.replaceChildren();
    try {
        const response = await fetch(detailMode ? '/api/shift-reports/' + id : '/api/shift-reports?limit=30');
        const data = await response.json();
        if (request !== shiftReportRequest) return;
        if (!response.ok || !data.success) {
            if (response.status === 404) { status.textContent = 'This shift report is no longer available.'; return; }
            throw new Error();
        }
        const reports = detailMode ? [data.report] : data.reports;
        status.textContent = reports.length ? '' : 'No guard shift reports have been submitted yet.';
        list.innerHTML = reports.map(report => {
            const time = value => window.urvoicTimestamp(value) || 'Not recorded';
            const count = value => Number.isInteger(value) && value >= 0 ? String(value) : 'Not recorded';
            const field = (label, value) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`;
            return `<details class="admin-shift-report" ${detailMode ? 'open' : ''}>
                <summary><span><strong>${escapeHtml(report.guard_name || 'Guard')}</strong><small>Shift date · ${escapeHtml(report.shift_date || 'Not recorded')}</small></span>
                    <span class="admin-shift-report__summary-time">${escapeHtml(time(report.shift_start_time))} → ${escapeHtml(time(report.shift_end_time))}</span></summary>
                <div class="admin-shift-report__details"><dl>${field('Shift start (IST)', time(report.shift_start_time))}
                    ${field('Shift end (IST)', time(report.shift_end_time))}${field('Duration', shiftDuration(report.duration_minutes))}
                    ${field('Visitor records', count(report.total_visitors))}${field('Service providers reported', count(report.total_service_providers))}
                    ${field('Submitted (IST)', time(report.created_at))}</dl>
                    <section><h3>Gate events / incidents</h3><p>${escapeHtml(report.incidents || 'None reported.')}</p></section>
                    <section><h3>Handover notes</h3><p>${escapeHtml(report.notes || 'No notes added.')}</p></section>
                </div></details>`;
        }).join('');
    } catch {
        if (request === shiftReportRequest) status.textContent = 'Could not load shift reports. Try opening Shift reports again.';
    }
}

function showPaymentsPage() {
    loadPlatformBills();
    navigateToView('payments-view');
    loadPayments();
}

function showResidentsChatPage() {
    navigateToView('residents-chat-view');
    window.urvoicChat.loadRooms();
}
function openChat(groupName, groupId, restore = false) {
    const id = Number(groupId);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    navigateToView('individual-chat-view', !restore);
    if (!restore) window.history.replaceState({view:'individual-chat-view', chatGroupId:id, chatTitle:groupName}, '', location.pathname);
    window.urvoicChat.start(id,groupName);
}

function showMyProfilePage() { 
    navigateToView('my-profile-view');
    loadAdminRecords();
    loadMyProfileData();
}

function loadMaintenanceRequests() {
    fetch('/api/maintenance-requests')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayMaintenanceRequests(data.requests || []);
            }
        })
        .catch(err => console.log('Error loading maintenance requests'));
}

function displayMaintenanceRequests(requests) {
    const table = document.getElementById('maintenance-table');
    if (!table) return;
    
    const tbody = table.querySelector('tbody');
    if (!tbody) return;
    
    let pendingCount = 0;
    let progressCount = 0;
    
    if (requests.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:20px;color:#999;">No maintenance requests</td></tr>';
    } else {
        tbody.innerHTML = requests.map(r => {
            if (r.status === 'pending') pendingCount++;
            if (r.status === 'in_progress') progressCount++;
            
            const date = new Date(r.created_at);
            const timeAgo = getTimeAgo(date);
            const assignedName = r.assigned_business_name ? escapeHtml(r.assigned_business_name) : '<span class="unassigned">Unassigned</span>';
            const safeStatus = escapeHtml(r.status);
            
            return `
                <tr data-status="${safeStatus}" data-id="${Number(r.id)}">
                    <td>
                        <div class="complaint-info">
                            <div class="complaint-text">${escapeHtml(r.title)}</div>
                            <div class="complaint-flat">Flat ${escapeHtml(r.flat_number)}</div>
                        </div>
                    </td>
                    <td>${escapeHtml(r.request_type)}</td>
                    <td>${escapeHtml(timeAgo)}</td>
                    <td><button class="assign-btn" onclick="openAssignModal(${Number(r.id)}, '${escapeHtml(r.assigned_business_id || 'unassigned')}')">${assignedName}</button></td>
                    <td>
                        <select class="status-select status-${safeStatus}" onchange="updateRequestStatus(${Number(r.id)}, this.value)">
                            <option value="pending" ${r.status === 'pending' ? 'selected' : ''}>Pending</option>
                            <option value="in_progress" ${r.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                            <option value="completed" ${r.status === 'completed' ? 'selected' : ''}>Completed</option>
                            <option value="closed" ${r.status === 'closed' ? 'selected' : ''}>Closed</option>
                        </select>
                    </td>
                    <td>
                        <div class="actions-menu">
                            <button type="button" class="admin-icon-action admin-icon-action--danger" aria-label="Delete maintenance request" title="Delete maintenance request" onclick="deleteRequest(${Number(r.id)})"><i data-lucide="trash-2"></i></button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    document.getElementById('maint-pending-count').textContent = pendingCount > 0 ? pendingCount : '';
    document.getElementById('maint-progress-count').textContent = progressCount > 0 ? progressCount : '';
    
    window.lucide?.createIcons();
    applyMaintenanceFilter();
}

function getTimeAgo(date) {
    const now = new Date();
    const diff = now - date;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 60) return `${minutes} min ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    return `${days} day${days > 1 ? 's' : ''} ago`;
}

function updateRequestStatus(requestId, status) {
    fetch(`/api/maintenance-requests/${requestId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: status })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Status updated!', 'success');
            loadMaintenanceRequests();
        } else {
            showToast(data.message || 'Failed to update status', 'error');
        }
    })
    .catch(err => showToast('Error updating status', 'error'));
}

async function deleteRequest(requestId) {
    if (!await window.urvoicDialog.confirm({"title": "Delete maintenance request?", "message": "This maintenance request will be removed.", "confirmLabel": "Delete request", "destructive": true})) return;
    
    fetch(`/api/maintenance-requests/${requestId}`, {
        method: 'DELETE'
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Request deleted!', 'success');
            loadMaintenanceRequests();
        } else {
            showToast(data.message || 'Failed to delete', 'error');
        }
    })
    .catch(err => showToast('Error deleting request', 'error'));
}

document.getElementById('admin-visitor-preapproval-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const feedback = form.querySelector('[role="status"]');
    button.disabled = true;
    feedback.textContent = '';
    try {
        const payload = Object.fromEntries(new FormData(form));
        for (const key of Object.keys(payload)) payload[key] = payload[key].trim();
        const response = await fetch('/api/visitor-log/pre-approve', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) throw new Error(result.message || 'Could not pre-approve this visitor.');
        form.reset();
        feedback.dataset.error = 'false';
        feedback.textContent = result.message || 'Visitor pre-approved.';
        loadVisitorLog();
    } catch (error) {
        feedback.dataset.error = 'true';
        feedback.textContent = error instanceof TypeError ? 'Connection error. Please try again.' : error.message;
    } finally {
        button.disabled = false;
    }
});

function loadVisitorLog() {
    fetch('/api/visitor-logs/history')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayVisitorLog(data.visitors || []);
            }
        })
        .catch(err => console.log('Error loading visitor log'));
    
    fetch('/api/visitors/pending')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayPendingVisitors(data.pending_visitors || []);
                const pendingCount = (data.pending_visitors || []).length;
                const pendingTab = document.querySelector('#visitorToggle .toggle-btn[data-target="pending-requests-list"]');
                if (pendingTab) {
                    pendingTab.textContent = `Pending Requests (${pendingCount})`;
                }
            }
        })
        .catch(err => console.log('Error loading pending visitors'));
}

function displayVisitorLog(visitors) {
    const historyContainer = document.querySelector('#visitor-log-view .item-grid'); 
    if (!historyContainer) return;
    
    if (visitors.length === 0) {
        historyContainer.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No visitors recorded yet</p>';
        return;
    }
    
    historyContainer.innerHTML = visitors.map(v => {
        let timeInfo = '';
        let statusClass = 'status-pending';
        let statusText = 'Pending';
        let iconType = 'user';
        
        if (v.status === 'exited') {
            statusClass = 'status-exited';
            statusText = 'Exited';
            iconType = 'log-out';
            if (v.entry_time) {
                const entryDate = new Date(v.entry_time);
                const entryTimeStr = entryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + entryDate.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
                const exitTimeStr = v.exit_time ? new Date(v.exit_time).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '';
                timeInfo = `Entered: ${entryTimeStr}<br>Exited: ${exitTimeStr}`;
            } else {
                timeInfo = 'Visit completed';
            }
        } else if (v.status === 'inside') {
            statusClass = 'status-entered';
            statusText = 'Inside';
            iconType = 'door-open';
            if (v.entry_time) {
                const entryDate = new Date(v.entry_time);
                const entryTimeStr = entryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + entryDate.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
                timeInfo = `Entered: ${entryTimeStr}`;
            } else {
                timeInfo = 'Currently inside';
            }
        } else if (v.status === 'denied' || v.permission_status === 'rejected' || v.permission_status === 'denied') {
            statusClass = 'status-denied';
            statusText = 'Denied';
            iconType = 'x-circle';
            const attemptDate = v.entry_time ? new Date(v.entry_time) : (v.created_at ? new Date(v.created_at) : new Date());
            const attemptTimeStr = attemptDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ', ' + attemptDate.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
            timeInfo = `Attempted: ${attemptTimeStr}`;
        } else if (v.is_pre_approved || v.permission_status === 'pre-approved' || v.permission_status === 'pre_approved') {
            statusClass = 'status-preapproved';
            statusText = 'Pre-Approved';
            iconType = 'calendar-check';
            if (v.expected_date) {
                timeInfo = `Expected: ${escapeHtml(v.expected_date)} at ${escapeHtml(v.expected_time || 'Any time')}`;
            } else {
                timeInfo = 'Awaiting arrival';
            }
        } else if (v.permission_status === 'approved') {
            statusClass = 'status-approved';
            statusText = 'Approved';
            iconType = 'check-circle';
            timeInfo = 'Awaiting entry';
        } else {
            statusClass = 'status-pending';
            statusText = 'Pending';
            iconType = 'clock';
            timeInfo = 'Awaiting approval';
        }
        
        const purposeIcon = (v.purpose || '').toLowerCase().includes('delivery') ? 'truck' : ((v.purpose || '').toLowerCase().includes('service') ? 'briefcase' : 'user');
        
        return `
            <div class="request-card">
                <div class="request-header">
                    <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;"><i data-lucide="${iconType}" style="width:18px; height:18px;"></i></div>
                    <div> 
                        <span class="request-user" style="display:block; font-weight:600;">${escapeHtml(v.visitor_name)}</span> 
                        <span class="request-flat" style="font-size:12px; color:var(--muted);">Flat No ${escapeHtml(v.flat_number)}</span> 
                    </div>
                    <span class="request-status ${statusClass}">${statusText}</span>
                </div>
                <div class="request-body">
                    <p class="visitor-history-icon"><i data-lucide="${purposeIcon}"></i> ${escapeHtml(v.purpose || 'Guest')}</p>
                    <p style="font-size: 14px; color: var(--muted); margin-top: 4px;">${timeInfo}</p>
                </div>
            </div>
        `;
    }).join('');
    window.lucide?.createIcons();
}

function displayPendingVisitors(visitors) {
    const container = document.getElementById('pending-visitor-entries');
    if (!container) return;
    
    if (visitors.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No pending visitor requests</p>';
        return;
    }
    
    container.innerHTML = visitors.map(v => {
        const vName = v.visitor_name || 'Visitor';
        return `
        <div class="visitor-card" data-id="${Number(v.id)}" style="display:flex; align-items:center; justify-content:space-between; padding:12px; border:1px solid var(--glass); border-radius:8px; margin-bottom:12px;">
            <div class="visitor-info" style="display:flex; align-items:center; gap:12px;">
                <div class="visitor-avatar" style="width:40px; height:40px; border-radius:50%; background:var(--blue-bg); display:flex; align-items:center; justify-content:center; font-weight:600; color:var(--blue);">${escapeHtml(vName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="visitor-name" style="font-weight:600;">${escapeHtml(vName)}</div>
                    <div class="visitor-detail" style="font-size:13px; color:var(--muted);">Flat ${escapeHtml(v.flat_number)} | ${escapeHtml(v.purpose || 'Guest')}</div>
                </div>
            </div>
            <div class="visitor-actions" style="display:flex; gap:8px;">
                ${v.resident_approval_required && !v.can_decide_as_host ? '<span class="request-status status-pending">Waiting for selected host</span>' : `
                <button class="btn-approve" onclick="approveVisitor(${Number(v.id)}, ${v.can_decide_as_host === true})" style="padding:8px 12px; background:var(--brand); color:white; border:none; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:4px;"><i data-lucide="check" style="width:16px; height:16px;"></i> Approve</button>
                <button class="btn-reject" onclick="denyVisitor(${Number(v.id)}, ${v.can_decide_as_host === true})" style="padding:8px 12px; background:#dc3545; color:white; border:none; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:4px;"><i data-lucide="x" style="width:16px; height:16px;"></i> Deny</button>`}
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
}

function approveVisitor(id, asHost = false) {
    fetch(asHost ? '/api/visitor-log/' + id + '/permission' : '/api/visitors/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(asHost ? { action: 'allow' } : { visitor_id: id })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Visitor approved!', 'success');
            loadVisitorLog();
        } else {
            showToast(data.message || 'Failed to approve', 'error');
        }
    })
    .catch(err => showToast('Error approving visitor', 'error'));
}

function denyVisitor(id, asHost = false) {
    fetch(asHost ? '/api/visitor-log/' + id + '/permission' : '/api/visitors/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(asHost ? { action: 'deny' } : { visitor_id: id })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Visitor denied', 'success');
            loadVisitorLog();
        } else {
            showToast(data.message || 'Failed to deny', 'error');
        }
    })
    .catch(err => showToast('Error denying visitor', 'error'));
}

const paymentDetails = new Map();

function loadPayments() {
    fetch('/api/payments')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayPayments(data.payments || []);
            }
        })
        .catch(err => console.log('Error loading payments'));
}

function displayPayments(payments) {
    paymentDetails.clear();
    for (const payment of payments) paymentDetails.set(Number(payment.id), payment);
    const container = document.getElementById('payment-summary-list-container');
    if (!container) return;
    
    const memberList = container.querySelector('.member-list');
    if (!memberList) return;
    
    if (payments.length === 0) {
        document.getElementById('payments-collected-total').textContent = '₹0';
        document.getElementById('payments-pending-total').textContent = '₹0';
        memberList.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No payment records</p>';
        return;
    }
    
    let collectedTotal = 0;
    let pendingTotal = 0;
    
    payments.forEach(p => {
        if (p.status === 'paid') {
            collectedTotal += parseFloat(p.amount);
        } else {
            pendingTotal += parseFloat(p.amount);
        }
    });
    
    const collectedEl = document.getElementById('payments-collected-total');
    const pendingEl = document.getElementById('payments-pending-total');
    if (collectedEl) collectedEl.textContent = `₹${collectedTotal.toLocaleString('en-IN')}`;
    if (pendingEl) pendingEl.textContent = `₹${pendingTotal.toLocaleString('en-IN')}`;
    
    memberList.innerHTML = payments.map(p => {
        const statusClass = p.status === 'paid' ? 'paid' : 'pending';
        const bgColor = p.status === 'paid' ? '#e5f6e8' : '#fdecec';
        const initial = (p.payer_name || 'U').charAt(0).toUpperCase();
        const dateStr = p.paid_date ? new Date(p.paid_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '--';
        
        return `
            <div class="member-list-item payment-summary-item" 
                 data-id="${Number(p.id)}" 
                 data-flat="${escapeHtml(p.flat_number)}" 
                 data-resident="${escapeHtml(p.payer_name)}" 
                 data-amount="₹${escapeHtml(p.amount)}" 
                 data-status="${escapeHtml(p.status)}" 
                 data-date="${escapeHtml(dateStr)}"
                 data-due-date="${escapeHtml(p.due_date || '')}"
                 data-has-attachment="${Boolean(p.photo_url)}"
                 role="button" tabindex="0"
                 onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showPaymentDetail(this); }"
                 onclick="showPaymentDetail(this)">
                <div class="profile-pic-placeholder-sm" style="background-color: ${bgColor};">${escapeHtml(initial)}</div>
                <div class="member-info">
                    <div class="member-name">${escapeHtml(p.payer_name || 'Unknown')}</div>
                    <div class="member-detail">Flat ${escapeHtml(p.flat_number)} · ${escapeHtml(p.description || 'Society bill')} · ₹${escapeHtml(p.amount)}</div>
                </div>
                <div class="member-actions">
                    <span class="payment-status-badge ${statusClass}">${p.status === 'paid' ? 'Paid' : p.proof?.status === 'submitted' ? 'Proof to review' : 'Pending'}</span>
                </div>
            </div>
        `;
    }).join('');
}

function showPaymentDetail(element) {
    const id = element.dataset.id;
    const flat = element.dataset.flat;
    const resident = element.dataset.resident;
    const amount = element.dataset.amount;
    const status = element.dataset.status;
    const date = element.dataset.date;
    
    document.getElementById('detail-flat').textContent = flat;
    document.getElementById('detail-resident').textContent = resident;
    document.getElementById('detail-amount').textContent = amount;
    document.getElementById('detail-status').textContent = status === 'paid' ? 'Paid' : 'Pending';
    document.getElementById('detail-date').textContent = date;
    document.getElementById('detail-month').textContent = element.dataset.dueDate || '—';
    const attachment = document.getElementById('detail-attachment');
    attachment.hidden = element.dataset.hasAttachment !== 'true';
    if (attachment.hidden) attachment.removeAttribute('href');
    else attachment.href = '/api/payments/' + id + '/photo';
    
    const detailView = document.getElementById('payment-detail-view');
    detailView.style.display = 'block';
    detailView.dataset.paymentId = id;
    
    const markPaidBtn = document.getElementById('btn-mark-paid');
    const reminderBtn = document.getElementById('btn-send-reminder');
    
    const proof = paymentDetails.get(Number(id))?.proof;
    const showActions = status === 'pending' && proof?.status !== 'submitted';
    markPaidBtn.style.display = showActions ? 'inline-flex' : 'none';
    reminderBtn.style.display = showActions ? 'inline-flex' : 'none';
    renderAdminPaymentProof(proof, status);
    const heading = document.getElementById('payment-detail-title');
    heading.tabIndex = -1;
    heading.focus();
}

function renderAdminPaymentProof(proof, paymentStatus) {
    const box = document.getElementById('admin-payment-proof');
    box.hidden = !proof;
    if (!proof) return;
    document.getElementById('admin-payment-proof-status').textContent = {
        submitted: 'Awaiting review. Check the photo against your payment records before approving.',
        approved: 'Proof approved.', rejected: 'Proof rejected. The resident can submit a new photo if the bill is still unpaid.'
    }[proof.status] || 'Payment proof received.';
    for (const [id, label, value] of [
        ['admin-payment-proof-note', 'Resident note: ', proof.note],
        ['admin-payment-proof-review-note', 'Review note: ', proof.review_note]
    ]) {
        const line = document.getElementById(id);
        line.hidden = !value;
        line.textContent = value ? label + value : '';
    }
    const link = document.getElementById('admin-payment-proof-photo');
    link.hidden = !proof.photo_url;
    if (proof.photo_url) link.href = proof.photo_url;
    else link.removeAttribute('href');
    document.getElementById('admin-payment-proof-review').hidden =
        proof.status !== 'submitted' || paymentStatus !== 'pending';
    document.getElementById('admin-payment-proof-feedback').value = '';
    document.getElementById('admin-payment-proof-error').textContent = '';
}

async function reviewPaymentProof(action) {
    const detail = document.getElementById('payment-detail-view');
    const paymentId = Number(detail.dataset.paymentId);
    const payment = paymentDetails.get(paymentId);
    const approve = document.getElementById('btn-approve-payment-proof');
    const reject = document.getElementById('btn-reject-payment-proof');
    if (approve.disabled || payment?.proof?.status !== 'submitted' || payment.status !== 'pending') return;
    const input = document.getElementById('admin-payment-proof-feedback');
    const feedback = document.getElementById('admin-payment-proof-error');
    if (!input.reportValidity()) return;
    const isApproval = action === 'approve';
    const confirmed = await window.urvoicDialog.confirm({
        title: isApproval ? 'Approve payment proof?' : 'Reject payment proof?',
        message: isApproval ? 'Only continue after confirming that the payment was received. This will mark the bill paid.'
            : 'The bill will stay unpaid. The resident can submit a new proof.',
        confirmLabel: isApproval ? 'Approve and mark paid' : 'Reject proof',
        destructive: !isApproval
    });
    if (!confirmed || approve.disabled || Number(detail.dataset.paymentId) !== paymentId) return;
    approve.disabled = reject.disabled = true;
    feedback.textContent = 'Saving review…';
    try {
        const response = await fetch('/api/payments/' + paymentId + '/proof/review', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({action, note: input.value.trim()})
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        detail.style.display = 'none';
        showToast(result.message || 'Review saved.', 'success');
        loadPayments();
    } catch (error) {
        if (Number(detail.dataset.paymentId) === paymentId) {
            feedback.textContent = error.message || 'Could not save review. Try again.';
        }
    } finally {
        approve.disabled = reject.disabled = false;
    }
}

function markAsPaid(paymentId) {
    fetch('/api/payments/mark-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_id: paymentId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Payment marked as paid!', 'success');
            document.getElementById('payment-detail-view').style.display = 'none';
            loadPayments();
        } else {
            showToast(data.message || 'Failed to update payment', 'error');
        }
    })
    .catch(err => showToast('Error updating payment', 'error'));
}

function sendReminder(paymentId) {
    fetch('/api/admin/payments/send-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_id: Number(paymentId) })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(data.message || 'Reminder sent successfully!', 'success');
        } else {
            showToast(data.message || 'Failed to send reminder', 'error');
        }
    })
    .catch(err => showToast('Error sending reminder', 'error'));
}

function initPaymentDetailButtons() {
    document.getElementById('btn-approve-payment-proof')?.addEventListener('click', () => reviewPaymentProof('approve'));
    document.getElementById('btn-reject-payment-proof')?.addEventListener('click', () => reviewPaymentProof('reject'));
    const markPaidBtn = document.getElementById('btn-mark-paid');
    const reminderBtn = document.getElementById('btn-send-reminder');
    const cancelBtn = document.getElementById('cancel-payment-detail-btn');
    
    if (markPaidBtn) {
        markPaidBtn.addEventListener('click', function() {
            const paymentId = document.getElementById('payment-detail-view').dataset.paymentId;
            if (paymentId) markAsPaid(paymentId);
        });
    }
    
    if (reminderBtn) {
        reminderBtn.addEventListener('click', function() {
            const paymentId = document.getElementById('payment-detail-view').dataset.paymentId;
            if (paymentId) sendReminder(paymentId);
        });
    }
    
    if (cancelBtn) {
        cancelBtn.addEventListener('click', function() {
            document.getElementById('payment-detail-view').style.display = 'none';
        });
    }
}

async function loadBillRecipients() {
    const select = document.getElementById('bill-recipient');
    select.replaceChildren(new Option('Loading residents…', ''));
    select.disabled = true;
    try {
        const response = await fetch('/api/admin/bill-recipients');
        const result = await response.json();
        if (!response.ok) throw new Error(result.message);
        select.replaceChildren(new Option(result.residents.length ? 'Select a resident' : 'No active residents', ''),
            ...result.residents.map(item => new Option(item.flat + ' · ' + item.name, item.id)));
        select.disabled = !result.residents.length;
    } catch {
        select.replaceChildren(new Option('Could not load residents', ''));
    }
}

function openCreateBillModal() {
    const modal = document.getElementById('create-bill-modal');
    if (modal) {
        modal.classList.add('active');
        loadBillRecipients();
        const today = new Date();
        const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 10);
        const dateInput = document.getElementById('bill-due-date');
        if (dateInput) {
            dateInput.value = nextMonth.getFullYear() + '-' + String(nextMonth.getMonth() + 1).padStart(2, '0') + '-10';
        }
        window.lucide?.createIcons();
    }
}

function closeCreateBillModal() {
    const modal = document.getElementById('create-bill-modal');
    if (modal) {
        modal.classList.remove('active');
        document.getElementById('create-bill-form').reset();
        document.getElementById('bill-individual-field').hidden = true;
    }
}

function initCreateBillForm() {
    const form = document.getElementById('create-bill-form');
    if (!form) return;
    
    form.addEventListener('submit', function(e) {
        e.preventDefault();
        submitCreateBill();
    });
    document.getElementById('bill-audience').addEventListener('change', event => {
        document.getElementById('bill-individual-field').hidden = event.target.value !== 'individual';
    });
    
    const modal = document.getElementById('create-bill-modal');
    if (modal) {
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                closeCreateBillModal();
            }
        });
    }
}

async function submitCreateBill() {
    const title = document.getElementById('bill-title').value.trim();
    const amount = document.getElementById('bill-amount').value;
    const dueDate = document.getElementById('bill-due-date').value;
    const description = document.getElementById('bill-description').value.trim();
    const photoInput = document.getElementById('bill-photo');
    const individual = document.getElementById('bill-audience').value === 'individual';
    const recipient = Number(document.getElementById('bill-recipient').value);
    if (individual && !recipient) {
        showToast('Select a resident to bill', 'error');
        return;
    }
    
    if (!title || !amount || !dueDate) {
        showToast('Please fill in all required fields', 'error');
        return;
    }
    
    const submitBtn = document.getElementById('submit-bill-btn');
    const originalText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i data-lucide="loader" style="width: 16px; height: 16px; margin-right: 8px; animation: spin 1s linear infinite;"></i>Sending...';
    window.lucide?.createIcons();
    
    const billData = {
        title: title,
        amount: parseFloat(amount),
        due_date: dueDate,
        description: description,
        recipient_id: individual ? recipient : null
    };
    
    try {
        billData.photo = await window.readUrvoicPhoto(photoInput.files[0]);
        const response = await fetch('/api/admin/create-bill', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(billData)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        showToast(data.message || 'Bill sent.', 'success');
        closeCreateBillModal();
        loadPayments();
    } catch (error) {
        showToast(error.message || 'Bill could not be sent.', 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalText;
        window.lucide?.createIcons();
    }
}



function publishAnnouncement() {
    const title = document.getElementById('ann-title').value;
    const content = document.getElementById('ann-desc').value;
    
    if (!title || !content) {
        showToast('Title and content are required', 'error');
        return;
    }
    
    const editId = document.getElementById('create-announcement-form').dataset.editId;
    const method = editId ? 'PUT' : 'POST';
    const url = editId ? `/api/announcements/${editId}` : '/api/announcements';

    fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title, content: content })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(`Announcement ${editId ? 'updated' : 'published'}!`, 'success');
            
            document.getElementById('ann-title').value = '';
            document.getElementById('ann-desc').value = '';
            document.getElementById('create-announcement-form').dataset.editId = '';
            document.getElementById('cancel-announcement-btn').click(); 
            
            loadAnnouncements();
        } else {
            showToast(data.message || 'Failed to publish', 'error');
        }
    })
    .catch(err => showToast('Error publishing announcement', 'error'));
}

function displayApprovedBusinesses(businesses) {
    const container = document.getElementById('approved-businesses-list');
    if (!container) return;
    
    if (!businesses || businesses.length === 0) {
        container.innerHTML = '<p class="member-empty">No registered businesses.</p>';
        return;
    }
    
    container.innerHTML = businesses.map(b => `
        <div class="service-card-admin" data-business-id="${Number(b.id)}">
            <div class="service-card-header">
                <div class="service-card-info">
                    <h3 class="service-card-title">${escapeHtml(b.business_name)}</h3>
                    <p class="service-card-owner">Owner: ${escapeHtml(b.full_name)}</p>
                </div>
                <div class="service-card-rating"><i data-lucide="star"></i><span>${escapeHtml(b.average_rating || '0.0')}</span></div>
            </div>
            <div class="service-card-footer">
                <span class="service-card-category">${escapeHtml(b.business_category || 'Service')}</span>
                <div class="member-actions" style="flex-direction: column; align-items: flex-end; gap: 8px;">
                    <div class="member-detail" style="font-weight: 600;">${escapeHtml(b.phone)}</div>
                    <button class="btn-primary" data-name="${escapeHtml(b.business_name)}" onclick="openAssignWorkModal(this.dataset.name, ${Number(b.id)})" style="max-width: 150px; margin: 0; padding: 8px 12px; font-size: 13px;">Assign Work</button>
                </div>
            </div>
        </div>
    `).join('');
    window.lucide?.createIcons();
}



const adminRecordConfig = {
    family:{url:'/api/family-members', key:'family_members', label:item => item.name + ' · ' + item.relationship},
    vehicle:{url:'/api/vehicles', key:'vehicles', label:item => item.vehicle_number + ' · ' + item.vehicle_type}
};
function initAdminRecords() {
    for (const form of document.querySelectorAll('[data-admin-record]')) form.addEventListener('submit', async event => {
        event.preventDefault();
        const kind = form.dataset.adminRecord, button = form.querySelector('[type="submit"]'), status = form.querySelector('[role="status"]');
        const values = Object.fromEntries(Array.from(new FormData(form), ([k,v]) => [k,v.trim()]));
        if (button.disabled || Object.values(values).some(value => !value)) return;
        button.disabled = true;
        try {
            await adminRequest(adminRecordConfig[kind].url, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)});
            form.reset(); status.textContent = ''; form.closest('dialog').close(); loadAdminRecords(kind);
        } catch (error) { status.textContent = error.message || 'Could not save the record.'; }
        finally { button.disabled = false; }
    });
}
async function loadAdminRecords(only) {
    for (const [kind, config] of Object.entries(adminRecordConfig)) {
        if (only && only !== kind) continue;
        const list = document.getElementById('admin-'+kind+'-records');
        try {
            const data = await adminRequest(config.url);
            const rows = data[config.key];
            list.replaceChildren();
            if (!rows.length) list.append(Object.assign(document.createElement('li'),{textContent:'No records yet.'}));
            for (const item of rows) {
                const row = document.createElement('li'), name = document.createElement('span'), remove = document.createElement('button');
                name.textContent = config.label(item); remove.type = 'button'; remove.className = 'btn-secondary'; remove.textContent = 'Remove'; remove.setAttribute('aria-label','Remove '+config.label(item));
                remove.addEventListener('click', async () => {
                    if (!await window.urvoicDialog.confirm({
                        title: 'Remove record?', message: config.label(item) + ' will be removed from your profile.',
                        confirmLabel: 'Remove record', destructive: true
                    })) return;
                    remove.disabled = true;
                    try { await adminRequest(config.url+'/'+Number(item.id),{method:'DELETE'}); loadAdminRecords(kind); }
                    catch (error) { remove.disabled = false; showToast(error.message || 'Could not remove the record.', 'error'); }
                });
                row.append(name,remove); list.append(row);
            }
        } catch { list.replaceChildren(Object.assign(document.createElement('li'),{textContent:'Could not load records.'})); }
    }
}
function loadMyProfileData() {
    fetch('/api/current-user')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.user) {
                const user = data.user;
                
                const sidebarName = document.querySelector('.sidebar-profile .profile-name');
                if (sidebarName) sidebarName.textContent = user.full_name || 'N/A';
                
                const sidebarFlat = document.querySelector('.sidebar-profile .profile-flat');
                if (sidebarFlat) sidebarFlat.textContent = user.society_name || 'N/A';
                
                const sidebarPlaceholder = document.querySelector('.sidebar-profile .profile-pic-placeholder');
                if (sidebarPlaceholder && user.full_name) sidebarPlaceholder.textContent = user.full_name.charAt(0).toUpperCase();

                const updateProfileField = (fieldName, newValue) => {
                    const item = document.querySelector(`#my-profile-view .profile-detail-item[data-field-name="${fieldName}"]`);
                    if (item) {
                        const valueSpan = item.querySelector('.profile-detail-value');
                        if (valueSpan) {
                            valueSpan.textContent = newValue;
                            valueSpan.dataset.originalValue = newValue;
                        }
                    }
                };

                updateProfileField("Name", user.full_name || 'N/A');
                updateProfileField("Email", user.email || 'N/A');
                updateProfileField("Phone No.", user.phone || 'N/A');
                updateProfileField("Phone", user.phone || 'N/A');
                updateProfileField("Role", user.role ? (user.role.charAt(0).toUpperCase() + user.role.slice(1)) : 'Resident');
                updateProfileField("Flat Number", user.flat_number || 'N/A');
                updateProfileField("Society", user.society_name || 'N/A');
                
                const placeholder = document.getElementById('admin-pic-placeholder');
                const profilePic = document.getElementById('admin-profile-pic');
                if (user.profile_photo && profilePic && placeholder) {
                    profilePic.src = user.profile_photo;
                    profilePic.style.display = 'block';
                    placeholder.style.display = 'none';
                } else if (placeholder && user.full_name) {
                    placeholder.textContent = user.full_name.charAt(0).toUpperCase();
                }
            }
        })
        .catch(err => console.error('Error loading current user data:', err));
}

async function loadPlatformBills() {
    const region = document.getElementById('admin-platform-bills');
    const currency = new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR'});
    try {
        const response = await fetch('/api/platform-bills');
        const result = await response.json();
        if (!response.ok) throw new Error(result.message);
        if (!result.bills.length) {
            region.textContent = 'No platform bills.';
            return;
        }
        const list = document.createElement('ul');
        list.className = 'billing-list';
        for (const bill of result.bills) {
            const row = document.createElement('li');
            const title = document.createElement('strong');
            title.textContent = bill.description + ' · ' + currency.format(bill.amount);
            const detail = document.createElement('p');
            detail.textContent = bill.status === 'paid' ? 'Paid · ' + window.urvoicTimestamp(bill.paid_date) :
                'Pending · Due ' + new Intl.DateTimeFormat('en-IN', {dateStyle: 'medium', timeZone: 'UTC'})
                    .format(new Date(bill.due_date));
            row.append(title, detail);
            if (bill.online_available) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'form-submit-btn';
                button.textContent = 'Pay online';
                button.addEventListener('click', async () => {
                    button.disabled = true;
                    try {
                        await window.openUrvoicCheckout(bill.id, 'Urvoic platform bill', loadPlatformBills);
                    } catch (error) {
                        showToast(error.message || 'Online payment unavailable.', 'error');
                    } finally {
                        button.disabled = false;
                    }
                });
                row.append(button);
            }
            list.append(row);
        }
        region.replaceChildren(list);
    } catch (error) {
        region.textContent = error.message || 'Platform bills could not load.';
    }
}
