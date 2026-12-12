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

function showLogoutConfirmation() {
    if (confirm('Do you want to logout or exit?')) {
        fetch('/api/logout', {method: 'POST'})
            .then(() => { window.location.href = '/'; })
            .catch(err => showToast('Logout failed', 'error'));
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
});


function addGuardActivity(text) {
    const list = document.querySelector('.activity-list');
    if (!list) return;
    const time = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const li = document.createElement('li');
    li.innerHTML = `<i data-lucide="check-circle" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(text)}</span><span class="activity-timestamp">${escapeHtml(time)}</span>`;
    list.insertBefore(li, list.firstChild);
    lucide.createIcons({nodes: [li.querySelector('i')]});
}




function initLogout() {
    const logoutBtn = document.querySelector('.btn-logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            fetch('/api/logout', {method: 'POST'})
            .then(() => { window.location.href = '/'; })
            .catch(err => showToast('Logout failed', 'error'));
        });
    }
}


// --- Toast Notification Function ---
function showToast(message, type) {
    window.urvoicToast(message, type);
}

// --- Rating Logic ---
function initRating() {
    const ratingContainer = document.getElementById('urvoic-rating');
    if (!ratingContainer) return; 
    const ratingMessage = document.getElementById('rating-message');
    
    const messages = {
        1: "Oh no! We'll work hard to improve.",
        2: "We appreciate your honest feedback.",
        3: "Thank you! We aim for better.",
        4: "Great to hear! We are close to perfect.",
        5: "Fantastic! Your 5-star rating makes our day!",
    };

    function setupStarListeners() {
        const stars = ratingContainer.querySelectorAll('svg');
        if (stars.length === 0) {
            setTimeout(setupStarListeners, 100);
            return;
        }
        
        stars.forEach((star, idx) => {
            star.style.cursor = 'pointer';
            star.addEventListener('click', () => {
                const clickedRating = idx + 1;
                stars.forEach((s, i) => {
                    if (i < clickedRating) {
                        s.setAttribute('fill', '#ff8c00');
                        s.setAttribute('stroke', '#ff8c00');
                    } else {
                        s.setAttribute('fill', 'none');
                        s.setAttribute('stroke', '#ccc');
                    }
                    s.style.pointerEvents = 'none';
                });
                if (ratingMessage) ratingMessage.textContent = messages[clickedRating];
                
                fetch('/api/rating', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ rating: clickedRating })
                })
                .then(res => res.json())
                .then(data => {
                    if (data.success) {
                        showToast('Thank you for your rating!', 'success');
                        if (ratingMessage) ratingMessage.textContent = 'Thank you for rating Urvoic!';
                    } else {
                        showToast('Failed to submit rating', 'error');
                    }
                })
                .catch(err => showToast('Error submitting rating', 'error'));
            });
            
            star.addEventListener('mouseover', () => {
                stars.forEach((s, i) => {
                    if (i <= idx) {
                        s.setAttribute('stroke', '#ff8c00');
                    } else {
                        s.setAttribute('stroke', '#ccc');
                    }
                });
            });
            
            star.addEventListener('mouseout', () => {
                stars.forEach(s => {
                    if (s.getAttribute('fill') !== '#ff8c00') {
                        s.setAttribute('stroke', '#ccc');
                    }
                });
            });
        });
    }
    
    setupStarListeners();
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
    loadPendingPermissions();
    loadVisitorHistory();
    
    // --- ADD THIS: Auto-Uppercase ---
    const flatInput = document.getElementById('visitor-flat');
    if (flatInput) {
        flatInput.addEventListener('input', function(e) {
            this.value = this.value.toUpperCase();
        });
    }
    // --------------------------------
    
    const form = document.getElementById('check-in-form');
    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            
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
                    purpose: purpose,
                    vehicle_number: vehicle
                })
            })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    showToast('Visitor entry logged!', 'success');
                    form.reset();
                    loadPendingPermissions();
                    addActivity(`New visitor: ${visitorName} to Flat ${flatNo}`);
                } else {
                    showToast(data.message || 'Failed to log visitor', 'error');
                }
            })
            .catch(err => showToast('Failed to log visitor', 'error'));
        });
    }
}

function loadPendingPermissions() {
    fetch('/api/visitors/pending')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('pending-permissions-list');
            if (!list) return;
            
            if (data.success && data.visitors && data.visitors.length > 0) {
                list.innerHTML = data.visitors.map(v => {
                    let icon = 'user';
                    if (v.purpose === 'Delivery') icon = 'truck';
                    if (v.purpose === 'Service') icon = 'hard-hat';
                    const statusClass = v.permission_status === 'approved' ? 'status-allowed' : 
                                        v.permission_status === 'denied' ? 'status-denied' : 'status-waiting';
                    const statusText = v.permission_status === 'approved' ? 'Allowed' : 
                                       v.permission_status === 'denied' ? 'Denied' : 'Waiting...';
                    return `
                        <div class="member-list-item" data-id="${Number(v.id)}">
                            <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;"><i data-lucide="${icon}"></i></div>
                            <div class="member-info" style="flex-grow: 2;">
                                <div class="member-name">${escapeHtml(v.visitor_name)} (${escapeHtml(v.purpose || 'Guest')})</div>
                                <div class="member-detail">To: ${escapeHtml(v.flat_number)} • ${v.entry_time ? escapeHtml(new Date(v.entry_time).toLocaleTimeString()) : 'Pending'}</div>
                            </div>
                            <span class="permission-status ${statusClass}">${statusText}</span>
                        </div>
                    `;
                }).join('');
                window.lucide?.createIcons();
            } else {
                list.innerHTML = '<p style="padding:16px;color:#666;text-align:center;">No pending permissions</p>';
            }
        })
        .catch(err => console.log('Loading pending permissions failed'));
}

function loadVisitorHistory() {
    fetch('/api/visitor-logs/history')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('admin-visitor-log-list');
            if (!list) return;
            
            if (data.success && data.visitors && data.visitors.length > 0) {
                list.innerHTML = data.visitors.slice(0, 10).map(v => {
                    const statusClass = v.exit_time ? 'status-exited' : 'status-entered';
                    const statusText = v.exit_time ? 'Exited' : 'Inside';
                    return `
                        <div class="member-list-item">
                            <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;"><i data-lucide="user"></i></div>
                            <div class="member-info" style="flex-grow: 2;">
                                <div class="member-name">${escapeHtml(v.visitor_name)} (${escapeHtml(v.purpose || 'Guest')})</div>
                                <div class="member-detail">To: ${escapeHtml(v.flat_number)} • ${v.entry_time ? escapeHtml(new Date(v.entry_time).toLocaleString()) : ''}</div>
                            </div>
                            <span class="visitor-status ${statusClass}">${statusText}</span>
                        </div>
                    `;
                }).join('');
                window.lucide?.createIcons();
            } else {
                list.innerHTML = '<p style="padding:16px;color:#666;text-align:center;">No visitor history yet</p>';
            }
        })
        .catch(err => console.log('Loading visitor history failed'));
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
            
            const today = new Date().toISOString().split('T')[0];
            
            fetch('/api/shift-reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    shift_date: today,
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
                    showGuardDashboardPage();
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
    loadResidentsForGuard();
    
    const searchInput = document.getElementById('resident-search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase();
            const residentCards = document.querySelectorAll('.resident-card');
            const noResultsEl = document.getElementById('no-resident-found');
            let foundOne = false;
            
            residentCards.forEach(card => {
                const searchTerm = (card.dataset.searchTerm || '').toLowerCase();
                if (searchTerm.includes(query)) {
                    card.style.display = '';
                    foundOne = true;
                } else {
                    card.style.display = 'none';
                }
            });
            
            if (noResultsEl) {
                noResultsEl.style.display = foundOne ? 'none' : 'block';
            }
        });
    }
    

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
    const searchInput = document.getElementById('heroSearchInput');
    const query = searchInput.value.toLowerCase().trim();
    
    if (query.includes('visitor')) {
        showVisitorLogPage();
    } else if (query.includes('gate')) {
        showGateStatusPage();
    } else if (query.includes('shift') || query.includes('report')) {
        showShiftReportPage();
    } else if (query.includes('resident')) {
        showResidentsPage();
    } else {
        showToast('No page found for "' + query + '"', 'success');
    }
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

function showVisitorLogPage() { 
    navigateToView('visitor-log-view');
    loadGuardVisitorLog();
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
    const today = new Date().toISOString().split('T')[0];
    
    fetch(`/api/visitor-log?date=${today}`)
        .then(res => res.json())
        .then(data => {
            if (data.success && data.visitors) {
                const visitors = data.visitors;
                const entered = visitors.length;
                const exited = visitors.filter(v => v.status === 'exited').length;
                const inside = entered - exited;
                const maintenance = visitors.filter(v => v.purpose && v.purpose.toLowerCase().includes('maintenance')).length;
                const delivery = visitors.filter(v => v.purpose && v.purpose.toLowerCase().includes('delivery')).length;
                
                document.getElementById('total-visitors-entered').textContent = entered;
                document.getElementById('total-visitors-left').textContent = exited;
                document.getElementById('visitors-inside').textContent = inside;
                document.getElementById('delivery-visitors').textContent = delivery;
            }
        })
        .catch(err => console.log('Error loading shift stats'));
}

function showResidentsPage() { 
    navigateToView('residents-view');
    loadResidentsForGuard();
}

function showMyProfilePage() { 
    navigateToView('my-profile-view');
    loadMyProfileData();
}



function loadGuardVisitorLog() {
    fetch('/api/visitor-log')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayGuardVisitorLog(data.visitors || []);
            }
        })
        .catch(err => console.log('Error loading visitor log'));
}

function displayGuardVisitorLog(visitors) {
    const container = document.getElementById('guard-visitor-list') || document.getElementById('admin-visitor-log-list');
    if (!container) return;
    
    if (visitors.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No visitors recorded today</p>';
        return;
    }
    
    container.innerHTML = visitors.map(v => {
        const date = v.entry_time ? new Date(v.entry_time) : null;
        const timeStr = date ? date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Pending';
        const state = v.entry_time ? 'Checked in' : 'Awaiting entry';
        const vName = v.visitor_name || 'Visitor';
        
        return `
            <div class="visitor-card" data-id="${Number(v.id)}">
                <div class="visitor-info">
                    <div class="visitor-avatar">${escapeHtml(vName.charAt(0).toUpperCase())}</div>
                    <div>
                        <div class="visitor-name">${escapeHtml(vName)}</div>
                        <div class="visitor-detail">Flat ${escapeHtml(v.flat_number)} | ${escapeHtml(v.purpose || 'Visit')}</div>
                    </div>
                </div>
                <div class="visitor-time">
                    <span class="entry-time">${escapeHtml(timeStr)}</span>
                    <span class="visitor-status ${v.entry_time ? 'status-inside' : ''}">${state}</span>
                </div>
            </div>
        `;
    }).join('');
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

function loadExpectedVisitors() {
    fetch('/api/visitors/expected')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayExpectedVisitors(data.visitors || []);
            }
        })
        .catch(() => { document.getElementById('expected-visitors-list').textContent = 'Expected visitors could not load.'; });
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
            <button class="btn-entry" onclick="markVisitorEntry(${Number(v.id)})">Record arrival</button>
        </div>
    `;}).join('');
}

function markVisitorEntry(visitorId) {
    fetch('/api/visitors/mark-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitor_id: visitorId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Entry recorded successfully', 'success');
            loadExpectedVisitors();

            loadGuardVisitorLog();
        } else {
            showToast(data.message || 'Failed to record entry', 'error');
        }
    })
    .catch(err => showToast('Error recording entry', 'error'));
}

function loadShiftHistory() {
    fetch('/api/guard/shift-history')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayShiftHistory(data.shifts || []);
            }
        })
        .catch(err => console.log('Error loading shift history'));
}

function displayShiftHistory(shifts) {
    const container = document.getElementById('shift-history-list');
    if (!container) return;
    
    if (shifts.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No shift records</p>';
        return;
    }
    
    container.innerHTML = shifts.map(s => {
        const date = new Date(s.timestamp);
        const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        const timeStr = date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
        
        return `
            <div class="shift-card">
                <div class="shift-info">
                    <span class="shift-action ${s.action === 'in' ? 'shift-in' : 'shift-out'}">${s.action === 'in' ? 'Check In' : 'Check Out'}</span>
                    <span class="shift-datetime">${dateStr} at ${timeStr}</span>
                </div>
            </div>
        `;
    }).join('');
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
const socket = io();
socket.on('expected_visitor_added', () => loadExpectedVisitors());
socket.on('gate_status_changed', () => {
    if (document.getElementById('gate-status-view').classList.contains('active-view')) loadGates();
    window.dispatchEvent(new Event('urvoic:notifications'));
});

// Guard listens for Resident's Approval
socket.on('visitor_permission_update', function(data) {
    const card = document.querySelector(`.member-list-item[data-id="${data.visitor_id}"]`);
    
    if (card) {
        if (data.action === 'allow') {
            const statusSpan = card.querySelector('.permission-status');
            if (statusSpan) {
                statusSpan.className = 'permission-status status-allowed';
                statusSpan.textContent = 'Allowed';
            }
            showToast(`Entry ALLOWED for ${data.visitor_name}`, 'success');
        } else if (data.action === 'deny') {
            const statusSpan = card.querySelector('.permission-status');
            if (statusSpan) {
                statusSpan.className = 'permission-status status-denied';
                statusSpan.textContent = 'Denied';
            }
            showToast(`Entry DENIED for ${data.visitor_name}`, 'error');
        }
    }
});

function showGuardAnnouncements() {
    navigateToView('announcement-view');
    window.urvoicAnnouncements.open();
}
