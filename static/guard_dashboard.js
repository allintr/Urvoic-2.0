// Guard Dashboard JavaScript
let navigationHistory = ['guard-dashboard-view'];
let currentView = 'guard-dashboard-view';

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function initHomeLinkNav() {
    const brandLink = document.querySelector('.brand');
    if (brandLink) {
        brandLink.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showGuardDashboardPage();
        });
    }
}

function initBackButtonHandling() {
    window.history.pushState({ view: 'guard-dashboard-view' }, '', window.location.pathname);
    
    window.addEventListener('popstate', (event) => {
        if (event.state && event.state.view) {
            if (event.state.view === 'guard-dashboard-view' && currentView === 'guard-dashboard-view') {
                showLogoutConfirmation();
                window.history.pushState({ view: 'guard-dashboard-view' }, '', window.location.pathname);
            } else {
                navigateToView(event.state.view, false);
            }
        } else {
            showLogoutConfirmation();
            window.history.pushState({ view: currentView }, '', window.location.pathname);
        }
    });
}

let logoutInProgress = false;

function showLogoutConfirmation() {
    return requestLogout(true);
}

async function requestLogout(confirmFirst = false) {
    if (logoutInProgress) return;
    logoutInProgress = true;
    try {
        if (confirmFirst && !await window.urvoicDialog.confirm({
            title: 'Log out of Urvoic?',
            message: 'You will need to sign in again to access this workspace.',
            confirmLabel: 'Log out',
            cancelLabel: 'Stay signed in',
        })) return;
        const response = await fetch('/api/logout', {method: 'POST'});
        if (!response.ok && response.status !== 401) throw new Error();
        window.location.href = '/';
    } catch {
        showToast('Could not log out. Try again.', 'error');
    } finally {
        logoutInProgress = false;
    }
}

function navigateToView(viewId, addToHistory = true) {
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


function getTimeAgo(date) {
    const seconds = Math.floor((new Date() - date) / 1000);
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' hours ago';
    return Math.floor(seconds / 86400) + ' days ago';
}

// --- MASTER "ON" SWITCH ---
// This runs all the setup functions after the page loads.
document.addEventListener('DOMContentLoaded', () => {
    window.lucide?.createIcons();
    
    initRating();
    initSidebar();
    initProfileEdit();
    initVisitorLogPage();

    initShiftReportPage();
    initResidentsPage();
    initLogout();

    initBackButtonHandling();
    initHomeLinkNav();

    loadMyProfileData();
    loadExpectedVisitors();
    document.getElementById('guard-tool-search')?.addEventListener('submit', event => {
        event.preventDefault(); handleSearch();
    });
    document.getElementById('guard-refresh-visitors')?.addEventListener('click', loadGuardVisitorLog);
});


function addGuardActivity(text) {
    const list = document.querySelector('.activity-list');
    if (!list) return;
    const time = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const li = document.createElement('li');
    li.innerHTML = `<i data-lucide="check-circle" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(text)}</span><span class="activity-timestamp">${escapeHtml(time)}</span>`;
    document.getElementById('guard-activity-empty')?.remove();
    list.prepend(li);
    window.lucide?.createIcons();
}




function initLogout() {
    const logoutBtn = document.querySelector('.btn-logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            requestLogout();
        });
    }
}


// --- Toast Notification Function ---
function showToast(message, type) {
    window.urvoicToast(message, type);
}

// --- Rating Logic ---
function initRating() {
    const buttons = Array.from(document.querySelectorAll('#urvoic-rating .ops-star'));
    const message = document.getElementById('rating-message');
    buttons.forEach(button => button.addEventListener('click', async () => {
        buttons.forEach(star => { star.disabled = true; });
        const rating = Number(button.dataset.rating);
        try {
            const response = await fetch('/api/rating', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({rating})});
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message);
            buttons.forEach(star => star.classList.toggle('is-rated', Number(star.dataset.rating) <= rating));
            message.textContent = 'Thanks for rating Urvoic.';
        } catch (error) {
            message.textContent = error.message || 'Could not save your rating. Try again.';
            buttons.forEach(star => { star.disabled = false; });
        }
    }));
}

function loadMyProfileData() {
    fetch('/api/current-user')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.user) {
                const user = data.user;
                
                const nameEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Name"] .profile-detail-value');
                if (nameEl) {
                    nameEl.textContent = user.full_name || 'N/A';
                    const input = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Name"] .profile-edit-input');
                    if (input) input.value = user.full_name || '';
                }
                
                const emailEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Email"] .profile-detail-value');
                if (emailEl) emailEl.textContent = user.email || 'N/A';
                
                const phoneEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Phone"] .profile-detail-value');
                if (phoneEl) {
                    phoneEl.textContent = user.phone || 'N/A';
                    const input = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Phone"] .profile-edit-input');
                    if (input) input.value = user.phone || '';
                }
                
                const roleEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Role"] .profile-detail-value');
                if (roleEl) roleEl.textContent = user.role ? (user.role.charAt(0).toUpperCase() + user.role.slice(1)) : 'Guard';
                
                const societyEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Society"] .profile-detail-value');
                if (societyEl) societyEl.textContent = user.society_name || 'N/A';
                
                const sidebarName = document.querySelector('.sidebar-profile .profile-name');
                if (sidebarName) sidebarName.textContent = user.full_name || 'Guard';
                
                const sidebarFlat = document.querySelector('.sidebar-profile .profile-flat');
                if (sidebarFlat) sidebarFlat.textContent = 'Guard';
                
                const sidebarInitial = document.querySelector('.sidebar-profile .profile-pic-placeholder');
                if (sidebarInitial && user.full_name) {
                    sidebarInitial.textContent = user.full_name.charAt(0).toUpperCase();
                }
                
                const placeholder = document.getElementById('guard-pic-placeholder');
                const profilePic = document.getElementById('guard-profile-pic');
                if (user.profile_photo && profilePic && placeholder) {
                    profilePic.src = user.profile_photo;
                    profilePic.style.display = 'block';
                    placeholder.style.display = 'none';
                } else if (placeholder && user.full_name) {
                    placeholder.textContent = user.full_name.charAt(0).toUpperCase();
                }
            }
        })
        .catch(err => console.log('Error loading profile data'));
}

// --- Sidebar & Notification Toggle ---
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
            closeAllPanels(); // Close all panels first
            if (!isOpen) {
                sidebar.classList.add('is-open');
                sidebarOverlay.classList.add('active');
                hamburgerBtn.classList.add('is-active');
            }
        });
    }
    if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeAllPanels); 
    if (notificationOverlay) notificationOverlay.addEventListener('click', closeAllPanels);
    
    // Close sidebar when a link is clicked
    if (sidebar) {
        sidebar.querySelectorAll('.btn-sidebar').forEach(btn => {
            btn.addEventListener('click', closeAllPanels);
        });
    }
}

// Global function to toggle notifications
function toggleNotifications() {
    const notificationPanel = document.getElementById('notificationPanel');
    const notificationOverlay = document.getElementById('notificationOverlay');
    if (!notificationPanel || !notificationOverlay) return;
    const isOpen = notificationPanel.classList.contains('active');
    
    // Close sidebar if open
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

let activityLog = [];

// --- Visitor Log Page Logic (UPDATED) ---
function initVisitorLogPage() {
    loadGuardVisitorLog();
    
    const flatInput = document.getElementById('visitor-flat');
    const host = document.getElementById('visitor-resident');
    const hostHelp = document.getElementById('visitor-resident-help');
    const form = document.getElementById('check-in-form');
    if (!form || !flatInput || !host || !hostHelp) return;
    const submit = form.querySelector('button[type="submit"]');
    let directory = null;
    let loading = null;
    let submitting = false;

    function renderHosts() {
        const flat = flatInput.value.trim().toUpperCase();
        const previous = host.value;
        const matches = (directory || []).filter(user => user.role === 'resident' &&
            (user.flat_number || '').trim().toUpperCase() === flat);
        const prompt = !flat ? 'Enter a flat number first' : loading ? 'Loading residents…' :
            !directory ? 'Resident list unavailable' : matches.length ? 'Select a resident' : 'No approved residents for this flat';
        host.replaceChildren(new Option(prompt, ''));
        for (const person of matches) host.add(new Option(person.full_name, String(person.id)));
        host.disabled = matches.length === 0;
        if (matches.some(person => String(person.id) === previous)) host.value = previous;
        else if (matches.length === 1) host.value = String(matches[0].id);
        hostHelp.textContent = flat && !loading && !directory ?
            'Could not load residents. Click the flat field to retry.' :
            'Only the selected resident receives the approval request.';
        if (submit) submit.disabled = !host.value || submitting;
    }

    function loadHosts() {
        if (directory || loading) return;
        loading = fetch('/api/guard/residents', {cache:'no-store'}).then(response => {
            if (!response.ok) throw new Error();
            return response.json();
        }).then(result => { directory = Array.isArray(result.residents) ? result.residents : []; })
            .catch(() => {}).finally(() => { loading = null; renderHosts(); });
        renderHosts();
    }

    flatInput.addEventListener('focus', loadHosts);
    flatInput.addEventListener('input', () => {
        flatInput.value = flatInput.value.toUpperCase();
        loadHosts();
        renderHosts();
    });
    host.addEventListener('change', renderHosts);
    renderHosts();

    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            
            if (submitting || !host.value) return;
            submitting = true;
            renderHosts();
            const visitorName = document.getElementById('visitor-name').value;
            const visitorMobile = document.getElementById('visitor-mobile').value;
            const flatNo = document.getElementById('visitor-flat').value;
            const purpose = document.getElementById('visitor-purpose').value;
            const vehicle = document.getElementById('visitor-vehicle')?.value || '';

            fetch('/api/visitor-log', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    visitor_name: visitorName,
                    visitor_phone: visitorMobile,
                    flat_number: flatNo,
                    resident_id: Number(host.value),
                    purpose: purpose,
                    vehicle_number: vehicle
                })
            })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    showToast(data.message || 'Permission request sent to the selected resident.', 'success');
                    form.reset();
                    loadGuardVisitorLog();
                    addGuardActivity(`New visitor: ${visitorName} to Flat ${flatNo}`);
                } else {
                    showToast(data.message || 'Failed to log visitor', 'error');
                    directory = null;
                    loadHosts();
                }
            })
            .catch(() => showToast('Failed to log visitor', 'error'))
            .finally(() => { submitting = false; renderHosts(); });
        });
    }
}





function approveVisitor(btn, name, flat) {
    const item = btn.closest('.member-list-item');
    item.innerHTML = `
        <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;"><i data-lucide="user"></i></div>
        <div class="member-info" style="flex-grow: 2;">
            <div class="member-name">${escapeHtml(name)}</div>
            <div class="member-detail">To: Flat ${escapeHtml(flat)}</div>
        </div>
        <span class="permission-status status-allowed">Allowed</span>
    `;
    lucide.createIcons({nodes: [item.querySelector('i')]});
    addActivity(`✓ Visitor ${name} ALLOWED to Flat ${flat}`);
    showToast(`${name} approved!`, 'success');
}

function denyVisitor(btn, name, flat) {
    btn.closest('.member-list-item').remove();
    addActivity(`✗ Visitor ${name} DENIED entry to Flat ${flat}`);
    showToast(`${name} denied!`, 'success');
}

function addActivity(text) {
    const now = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    activityLog.unshift({ text, time: now });
    if (activityLog.length > 10) activityLog.pop();
    updateActivityDisplay();
}

function updateActivityDisplay() {
    const list = document.querySelector('.activity-list');
    if (!list) return;
    list.innerHTML = activityLog.map(a => `
        <li>
            <i data-lucide="check-circle" class="activity-icon-sm" style="color: var(--brand);"></i>
            <span class="activity-text">${escapeHtml(a.text)}</span>
            <span class="activity-timestamp">${escapeHtml(a.time)}</span>
        </li>
    `).join('');
    lucide.createIcons({nodes: list.querySelectorAll('i')});
}




// --- Maintenance Visitors Page Logic (REPLACED) ---
// This is the new function that handles all your requests


// This is the new helper function for checking-in staff

// --- (End of Replaced Section) ---


// --- Shift Report Page Logic ---
function initShiftReportPage() {
    const form = document.getElementById('shift-report-form');
    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            
            const shiftStart = document.getElementById('shift-start')?.value || '';
            const shiftEnd = document.getElementById('shift-end')?.value || '';
            const shiftType = document.getElementById('shift-type')?.value || '';
            const incidents = document.getElementById('shift-incidents')?.value || document.getElementById('gate-status-notes')?.value || '';
            const notes = document.getElementById('shift-notes')?.value || '';
            const serviceProviders = document.getElementById('service-providers-count')?.value || 0;
            
            if (!shiftStart || !shiftEnd || shiftEnd <= shiftStart) {
                showToast('Choose an end time after the start time.', 'error'); return;
            }
            const shiftDate = shiftStart.slice(0, 10);
            
            fetch('/api/shift-reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    shift_date: shiftDate,
                    shift_start_time: shiftStart,
                    shift_end_time: shiftEnd,
                    shift_type: shiftType,
                    incidents: incidents,
                    notes: notes,
                    total_service_providers: parseInt(serviceProviders) || 0
                })
            })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    showToast('Shift Report Submitted! Admins have been notified.', 'success');
                    form.reset();
                    loadShiftHistory();
                    addGuardActivity('Shift report submitted');
                } else {
                    showToast(data.message || 'Failed to submit shift report', 'error');
                }
            })
            .catch(err => {
                console.error('Error submitting shift report:', err);
                showToast('Failed to submit shift report', 'error');
            });
        });
    }
}

// --- NEW: Residents Page Logic ---
function initResidentsPage() {
    document.getElementById('resident-search-input')?.addEventListener('input', updateGuardDirectoryFilter);
    loadResidentsForGuard();
}
function updateGuardDirectoryFilter() {
    const query = (document.getElementById('resident-search-input')?.value || '').trim().toLowerCase();
    const cards = [...document.querySelectorAll('#resident-directory-list .resident-card')];
    let shown = 0;
    cards.forEach(card => {
        const matches = (card.dataset.searchTerm || '').includes(query);
        card.style.display = matches ? '' : 'none';
        if (matches) shown++;
    });
    const empty = document.getElementById('no-resident-found');
    if (empty) empty.style.display = query && !shown && cards.length ? 'block' : 'none';
}




// --- Profile Edit Logic ---
function initProfileEdit() {
    window.installUrvoicProfileEdit();
}


// --- Modal Logic ---

function focusSearch() {
    showGuardDashboardPage();
    const searchInput = document.getElementById('heroSearchInput');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => { searchInput.focus(); }, 300);
}

function handleSearch() {
    const query = document.getElementById('heroSearchInput').value.toLowerCase().trim();
    if (/visitor|entry|permission|check.in/.test(query)) showVisitorLogPage();
    else if (/gate|arrival/.test(query)) showGateStatusPage();
    else if (/shift|report/.test(query)) showShiftReportPage();
    else if (/resident|directory|flat/.test(query)) showResidentsPage();
    else if (/announcement|notice/.test(query)) showGuardAnnouncements();
    else if (/profile|account/.test(query)) showMyProfilePage();
    else showToast('No workspace tool matched that search.', 'info');
}


// --- View-Switching Logic ---
const allViews = document.querySelectorAll('.view-section');
const guardDashboardView = document.getElementById('guard-dashboard-view');
const visitorLogView = document.getElementById('visitor-log-view');
const gateStatusView = document.getElementById('gate-status-view');
const shiftReportView = document.getElementById('shift-report-view');
const residentsView = document.getElementById('residents-view');
const myProfileView = document.getElementById('my-profile-view');
const infoView = document.getElementById('info-view');

function hideAllViews() {
    allViews.forEach(view => view.classList.remove('active-view'));
}

function showGuardDashboardPage() {
    navigateToView('guard-dashboard-view');

}

function showVisitorLogPage(focusForm = false) {
    navigateToView('visitor-log-view');
    loadGuardVisitorLog();
    if (focusForm === true) document.getElementById('visitor-name')?.focus();
}

function showGateStatusPage() { 
    navigateToView('gate-status-view');
    loadExpectedVisitors();

    loadGates();
}



function showShiftReportPage() { 
    navigateToView('shift-report-view');
    loadShiftHistory();
    loadShiftReportStats();
}

function loadShiftReportStats() {
    return loadGuardVisitorLog();
}

function showResidentsPage() { 
    navigateToView('residents-view');
    loadResidentsForGuard();
}

function showMyProfilePage() { 
    navigateToView('my-profile-view');
    loadMyProfileData();
}



async function loadGuardVisitorLog() {
    try {
        const response = await fetch('/api/visitor-log');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        displayGuardVisitorLog(result.visitors || []);
    } catch {
        for (const id of ['pending-permissions-list','admin-visitor-log-list'])
            document.getElementById(id).innerHTML = '<p class="ops-empty">Could not load visitors. Use Refresh to retry.</p>';
        for (const id of ['guard-kpi-pending','guard-kpi-entries']) document.getElementById(id).textContent = '—';
    }
}
function guardIndiaDate(value = new Date()) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.valueOf())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {year:'numeric', month:'2-digit', day:'2-digit', timeZone:'Asia/Kolkata'}).formatToParts(date);
    return ['year','month','day'].map(type => parts.find(part => part.type === type).value).join('-');
}

function displayGuardVisitorLog(visitors) {
    const today = guardIndiaDate();
    const pending = visitors.filter(v => v.permission_status === 'pending' && !v.entry_time);
    const ready = visitors.filter(v => ['approved','allowed','pre-approved'].includes(v.permission_status) &&
        !['inside','exited','denied','rejected'].includes(v.status) && (!v.expected_date || v.expected_date === today));
    const entries = visitors.filter(v => v.entry_time && guardIndiaDate(v.entry_time) === today);
    const exits = visitors.filter(v => v.exit_time && guardIndiaDate(v.exit_time) === today);
    const counts = {'guard-kpi-pending':pending.length, 'guard-kpi-entries':entries.length,
        'total-visitors-entered':entries.length, 'total-visitors-left':exits.length, 'visitors-inside':entries.filter(v => !v.exit_time).length,
        'maintenance-visitors':entries.filter(v => /service|maintenance/i.test(v.purpose || '')).length,
        'delivery-visitors':entries.filter(v => /delivery/i.test(v.purpose || '')).length};
    for (const [id,count] of Object.entries(counts)) document.getElementById(id).textContent = count;
    const row = (v, status, extra='') => {
        const time = v.entry_time || v.created_at;
        return `<article class="ops-record"><div><strong>${escapeHtml(v.visitor_name)}</strong>
            <p>Flat ${escapeHtml(v.flat_number)} · ${escapeHtml(v.purpose || 'Visit')}</p>
            ${time ? `<small>${escapeHtml(new Date(time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}))} IST</small>` : ''}</div>
            <div class="ops-record-actions">${status}${extra}</div></article>`;
    };
    const approved = ready.map(v => row(v, '<span class="ops-tag ops-tag--good">Approved</span>',
        `<button type="button" class="ops-primary" onclick="markVisitorEntry(${Number(v.id)}, this)">Check in</button>`));
    const waiting = pending.map(v => row(v,'<span class="ops-tag ops-tag--waiting">Waiting for resident</span>'));
    document.getElementById('pending-permissions-list').innerHTML = [...approved,...waiting].join('') || '<p class="ops-empty">No visitors are waiting for approval or check-in.</p>';
    const history = visitors.filter(v => v.entry_time || ['denied','rejected'].includes(v.status) || v.permission_status === 'denied');
    document.getElementById('admin-visitor-log-list').innerHTML = history.slice(0,12).map(v => row(v, v.exit_time ?
        '<span class="ops-tag">Exited</span>' : v.entry_time ? '<span class="ops-tag ops-tag--good">Checked in</span>' :
        '<span class="ops-tag ops-tag--waiting">Denied</span>')).join('') || '<p class="ops-empty">No visitor activity recorded yet.</p>';
}







function loadGates() {
    fetch('/api/gates')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayGates(data.gates || []);
            }
        })
        .catch(err => console.log('Error loading gates'));
}

function displayGates(gates) {
    const container = document.getElementById('gate-operations-list');
    if (!container) return;
    
    if (gates.length === 0) {
        container.innerHTML = '<li style="text-align:center;color:#999;padding:20px;">No gates configured</li>';
        return;
    }
    
    container.innerHTML = gates.map(g => {
        const isOpen = g.status === 'open';
        const statusClass = isOpen ? 'gate-status-open' : 'gate-status-closed';
        const statusText = isOpen ? 'Open' : 'Closed';
        const btnClass = isOpen ? 'btn-gate-close' : 'btn-gate-open';
        const btnText = isOpen ? 'Close Gate' : 'Open Gate';
        const updatedInfo = g.updated_by_name ? `Last updated by ${escapeHtml(g.updated_by_name)}` : '';
        
        return `
            <li class="profile-detail-item gate-item" data-gate-id="${Number(g.id)}">
                <div class="profile-detail-info" style="flex: 1;">
                    <span class="profile-detail-label">${escapeHtml(g.gate_name)}</span>
                    <span class="profile-detail-value ${statusClass}">
                        <i data-lucide="${isOpen ? 'door-open' : 'lock'}" style="width: 16px; height: 16px; margin-right: 4px;"></i>
                        ${statusText}
                    </span>
                    ${updatedInfo ? `<span class="gate-updated-info" style="font-size: 12px; color: #888;">${updatedInfo}</span>` : ''}
                </div>
                <button class="form-submit-btn ${btnClass}" onclick="toggleGateStatus(${Number(g.id)}, '${isOpen ? 'closed' : 'open'}')" style="padding: 8px 16px; font-size: 14px; max-width: 120px;">
                    ${btnText}
                </button>
            </li>
        `;
    }).join('');
    window.lucide?.createIcons();
}

function toggleGateStatus(gateId, newStatus) {
    fetch(`/api/gates/${gateId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast(data.message, 'success');
            loadGates();
        } else {
            showToast(data.message || 'Failed to update gate status', 'error');
        }
    })
    .catch(err => showToast('Error updating gate status', 'error'));
}

async function loadExpectedVisitors() {
    try {
        const response = await fetch('/api/visitors/expected');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        const visitors = result.visitors || [];
        document.getElementById('guard-kpi-expected').textContent = visitors.length;
        displayExpectedVisitors(visitors);
    } catch {
        document.getElementById('expected-visitors-list').innerHTML = '<p class="ops-empty">Expected visitors could not load.</p>';
        document.getElementById('guard-kpi-expected').textContent = '—';
    }
}

function displayExpectedVisitors(visitors) {
    const container = document.getElementById('expected-visitors-list');
    if (!container) return;
    
    if (visitors.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No expected visitors</p>';
        return;
    }
    
    container.innerHTML = visitors.map(v => {
        const vName = v.visitor_name || 'Visitor';
        return `
        <div class="expected-visitor-card" data-id="${Number(v.id)}">
            <div class="visitor-info">
                <div class="visitor-avatar">${escapeHtml(vName.charAt(0).toUpperCase())}</div>
                <div>
                    <div class="visitor-name">${escapeHtml(vName)}</div>
                    <div class="visitor-detail">Flat ${escapeHtml(v.flat_number)} · ${escapeHtml(v.purpose || 'Visit')}</div>
                    <div class="visitor-detail">${v.is_pre_approved ? 'Resident pre-approved' : 'Permission received'}${v.expected_time ? ' · ' + escapeHtml(v.expected_time) + ' IST' : ''}</div>
                </div>
            </div>
            <button class="btn-entry" onclick="markVisitorEntry(${Number(v.id)}, this)">Record arrival</button>
        </div>
    `;}).join('');
}

async function markVisitorEntry(visitorId, button) {
    if (button?.disabled) return;
    if (button) button.disabled = true;
    try {
        const response = await fetch('/api/visitors/mark-entry', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitor_id:visitorId})});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        showToast('Visitor checked in.', 'success');
        addGuardActivity('Visitor checked in');
        await Promise.all([loadExpectedVisitors(), loadGuardVisitorLog()]);
    } catch (error) {
        showToast(error.message || 'Could not check in this visitor.', 'error');
        if (button) button.disabled = false;
    }
}

async function loadShiftHistory() {
    const container = document.getElementById('shift-history-list');
    try {
        const response = await fetch('/api/shift-reports');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        container.innerHTML = (result.reports || []).slice(0,12).map(report =>
            `<article class="ops-record"><div><strong>Shift report · ${escapeHtml(report.shift_date)}</strong><p>${Number(report.total_visitors) || 0} visitors recorded</p>
            ${report.incidents ? `<p>${escapeHtml(report.incidents)}</p>` : ''}</div><span class="ops-tag ops-tag--good">Submitted</span></article>`
        ).join('') || '<p class="ops-empty">No reports submitted yet.</p>';
    } catch {
        container.innerHTML = '<p class="ops-empty">Could not load submitted reports.</p>';
    }
}



function loadResidentsForGuard() {
    const container = document.getElementById('resident-directory-list');
    if (!container) return;
    
    container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">Loading residents...</p>';
    
    fetch('/api/guard/residents')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayResidentsForGuard(data.residents || []);
            } else {
                container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">Failed to load residents</p>';
            }
        })
        .catch(err => {
            console.log('Error loading residents:', err);
            container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">Error loading residents</p>';
        });
}

function displayResidentsForGuard(residents) {
    const container = document.getElementById('resident-directory-list');
    if (!container) return;
    if (!residents.length) {
        container.textContent = 'No residents found.';
        updateGuardDirectoryFilter();
        return;
    }
    container.replaceChildren(...residents.map(resident => {
        const card = document.createElement('article');
        card.className = 'guard-contact-card';
        const name = document.createElement('strong');
        name.textContent = resident.full_name;
        const flat = document.createElement('p');
        flat.textContent = 'Flat ' + (resident.flat_number || '—');
        const phone = document.createElement(resident.phone ? 'a' : 'span');
        phone.textContent = resident.phone || 'No phone number';
        if (resident.phone) phone.href = 'tel:' + resident.phone.replace(/[^0-9+]/g, '');
        card.dataset.searchTerm = [resident.full_name, resident.flat_number, resident.phone].join(' ').toLowerCase();
        card.classList.add('resident-card', 'member-list-item');
        card.append(name, flat, phone);
        return card;
    }));
    updateGuardDirectoryFilter();
}



function navigateToInfo(pageKey) {
    hideAllViews();
    const data = pageData[pageKey];
    if (data) {
        document.getElementById('pageTitle').innerText = data.title;
        document.getElementById('pageSubtitle').innerText = data.subtitle;
        document.getElementById('pageContent').innerHTML = data.content;
        infoView.classList.add('active-view');
        // This is important for the FAQ icons
        window.lucide?.createIcons();
        window.scrollTo(0, 0);
    }
}
// --- REAL-TIME UPDATES ---
const guardSocket = typeof io === 'function' ? io() : null;
guardSocket?.on('expected_visitor_added', () => { loadExpectedVisitors(); loadGuardVisitorLog(); });
guardSocket?.on('gate_status_changed', () => {
    if (document.getElementById('gate-status-view').classList.contains('active-view')) loadGates();
    window.dispatchEvent(new Event('urvoic:notifications'));
});
guardSocket?.on('visitor_permission_update', data => {
    loadGuardVisitorLog();
    loadExpectedVisitors();
    if (data?.visitor_name) showToast(`Entry ${data.action === 'allow' ? 'approved' : 'denied'} for ${data.visitor_name}.`, data.action === 'allow' ? 'success' : 'info');
});
guardSocket?.on('visitor_update', () => { loadGuardVisitorLog(); loadExpectedVisitors(); });

function showGuardAnnouncements() {
    navigateToView('announcement-view');
    window.urvoicAnnouncements.open();
}
