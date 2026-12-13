// Resident Dashboard JavaScript
let navigationHistory = ['resident-dashboard-view'];
let currentView = 'resident-dashboard-view';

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
            showDashboardPage();
        });
    }
}

function initBackButtonHandling() {
    window.history.pushState({ view: 'resident-dashboard-view' }, '', window.location.pathname);
    
    window.addEventListener('popstate', (event) => {
        if (event.state && event.state.view) {
            if (event.state.view === 'resident-dashboard-view' && currentView === 'resident-dashboard-view') {
                showLogoutConfirmation();
                window.history.pushState({ view: 'resident-dashboard-view' }, '', window.location.pathname);
            } else {
                if (event.state.view === 'individual-chat-view' && event.state.chatGroupId) openChat(event.state.chatTitle, event.state.chatGroupId, true);
                else {
                    navigateToView(event.state.view, false);
                    if (event.state.view === 'residents-chat-view') window.urvoicChat.loadRooms();
                }
            }
        } else {
            showLogoutConfirmation();
            window.history.pushState({ view: currentView }, '', window.location.pathname);
        }
    });
}

let residentLogoutPending = false;
async function showLogoutConfirmation() {
    if (residentLogoutPending) return;
    residentLogoutPending = true;
    try {
        const approved = await window.urvoicDialog.confirm({
            title: 'Sign out?',
            message: 'You can sign back in to your resident workspace any time.',
            confirmLabel: 'Sign out',
            cancelLabel: 'Stay signed in'
        });
        if (!approved) return;
        const response = await fetch('/api/logout', {method: 'POST'});
        if (!response.ok && response.status !== 401) throw new Error('Logout failed');
        window.location.assign('/');
    } catch {
        showToast('Could not sign out. Please try again.', 'error');
    } finally {
        residentLogoutPending = false;
    }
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
            try {
                window.history.pushState({ view: viewId }, '', window.location.pathname);
            } catch (error) {
                console.debug('History update unavailable.', error.name);
            }
        }
        
        window.scrollTo(0, 0);
        window.lucide?.createIcons();
    }
}

function loadActivityLogs() {
    fetch('/api/activity-logs?user_only=true')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.activities) {
                const list = document.getElementById('resident-activity-list');
                if (list && data.activities.length > 0) {
                    list.innerHTML = data.activities.slice(0, 5).map(act => {
                        const statusClass = getStatusClass(act.action || '');
                        return `<li><span class="activity-item-status ${statusClass}">${escapeHtml(act.action)}</span> ${escapeHtml(act.description)}<time class="activity-timestamp">${escapeHtml(window.urvoicTimestamp(act.created_at))}</time></li>`;
                    }).join('');
                } else if (list) {
                    list.innerHTML = '<li style="text-align:center;color:#999;padding:20px;">No recent activity</li>';
                }
            }
        })
        .catch(err => console.log('Activity loaded with defaults'));
}

function getStatusClass(action) {
    if (action.includes('Completed') || action.includes('Approved')) return 'status-blue';
    if (action.includes('Confirmed') || action.includes('Paid')) return 'status-green';
    if (action.includes('Overdue') || action.includes('Pending')) return 'status-red';
    return 'status-blue';
}

function getTimeAgo(date) {
    const seconds = Math.floor((new Date() - date) / 1000);
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' hours ago';
    return Math.floor(seconds / 86400) + ' days ago';
}

function paintResidentStars(container, selected) {
    container.querySelectorAll('button').forEach(button => {
        const score = Number(button.dataset.rating || button.dataset.value);
        button.classList.toggle('is-filled', score <= selected);
        button.setAttribute('aria-pressed', String(score === selected));
    });
}

function initRatingStars() {
    const container = document.getElementById('urvoic-rating');
    const status = document.getElementById('rating-message');
    container?.addEventListener('click', async event => {
        const button = event.target.closest('button[data-rating]');
        if (!button || button.disabled) return;
        const buttons = [...container.querySelectorAll('button')];
        buttons.forEach(item => { item.disabled = true; });
        try {
            const response = await fetch('/api/rating', {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({rating: Number(button.dataset.rating)})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message);
            paintResidentStars(container, Number(button.dataset.rating));
            status.textContent = 'Thank you for your feedback.';
        } catch (error) {
            status.textContent = error.message || 'Could not submit your rating. Please try again.';
        } finally {
            buttons.forEach(item => { item.disabled = false; });
        }
    });
}

function loadMyProfileData() {
    fetch('/api/current-user')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.user) {
                const user = data.user;
                
                const nameEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Name"] .profile-detail-value');
                if (nameEl) nameEl.textContent = user.full_name || 'N/A';
                
                const emailEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Email"] .profile-detail-value');
                if (emailEl) emailEl.textContent = user.email || 'N/A';
                
                const phoneEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Phone No."] .profile-detail-value');
                if (phoneEl) phoneEl.textContent = user.phone || 'N/A';
                
                const roleEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Role"] .profile-detail-value');
                if (roleEl) roleEl.textContent = user.role ? (user.role.charAt(0).toUpperCase() + user.role.slice(1)) : 'Resident';
                
                const flatEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Flat Number"] .profile-detail-value');
                if (flatEl) flatEl.textContent = user.flat_number || 'N/A';
                
                const societyEl = document.querySelector('#my-profile-view .profile-detail-item[data-field-name="Society"] .profile-detail-value');
                if (societyEl) societyEl.textContent = user.society_name || 'N/A';
                
                const sidebarName = document.querySelector('.sidebar-profile .profile-name');
                if (sidebarName) sidebarName.textContent = user.full_name || 'Resident';
                
                const sidebarFlat = document.querySelector('.sidebar-profile .profile-flat');
                if (sidebarFlat) sidebarFlat.textContent = user.flat_number ? 'Flat ' + user.flat_number : 'Resident';
                
                const sidebarInitial = document.querySelector('.sidebar-profile .profile-pic-placeholder');
                if (sidebarInitial && user.full_name) {
                    sidebarInitial.textContent = user.full_name.charAt(0).toUpperCase();
                }
                
                const placeholder = document.getElementById('resident-pic-placeholder');
                const profilePic = document.getElementById('resident-profile-pic');
                if (user.profile_photo && profilePic && placeholder) {
                    profilePic.src = user.profile_photo;
                    profilePic.style.display = 'block';
                    placeholder.style.display = 'none';
                } else if (placeholder && user.full_name) {
                    placeholder.textContent = user.full_name.charAt(0).toUpperCase();
                }
                
                const editable = { 'Name': user.full_name, 'Phone No.': user.phone, 'Gender': user.gender, 'Bio': user.bio };
                for (const [field, value] of Object.entries(editable)) {
                    const element = document.querySelector('#my-profile-view [data-field-name="' + field + '"] .profile-detail-value');
                    if (!element) continue;
                    element.textContent = value || 'Not set';
                    element.dataset.originalValue = value || '';
                }
                loadFamilyMembers();
                loadVehicles();
            }
        })
        .catch(err => console.log('Error loading profile data'));
}

function loadFamilyMembers() {
    fetch('/api/family-members')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('family-members-list');
            if (data.success && data.family_members && list) {
                if (data.family_members.length === 0) {
                    list.innerHTML = '<li style="color: var(--muted); font-size: 13px;">No family members added yet</li>';
                } else {
                    list.innerHTML = data.family_members.map(m => `
                        <li style="margin-bottom: 5px; display: flex; justify-content: space-between; align-items: center;">
                            <span>${escapeHtml(m.name)} (${escapeHtml(m.relationship)})${m.age ? ', Age: ' + escapeHtml(m.age) : ''}</span>
                            <button style="background: none; border: none; color: #e74c3c; cursor: pointer; font-size: 12px;" onclick="deleteFamilyMember(${Number(m.id)})">Remove</button>
                        </li>
                    `).join('');
                }
            }
        })
        .catch(err => console.log('Error loading family members'));
}

function loadVehicles() {
    fetch('/api/vehicles')
        .then(res => res.json())
        .then(data => {
            const list = document.getElementById('vehicles-list');
            if (data.success && data.vehicles && list) {
                if (data.vehicles.length === 0) {
                    list.innerHTML = '<li style="color: var(--muted); font-size: 13px;">No vehicles added yet</li>';
                } else {
                    list.innerHTML = data.vehicles.map(v => `
                        <li style="margin-bottom: 5px; display: flex; justify-content: space-between; align-items: center;">
                            <span>${escapeHtml(v.vehicle_type)} - ${escapeHtml(v.vehicle_number)}${v.vehicle_model ? ' (' + escapeHtml(v.vehicle_model) + ')' : ''}</span>
                            <button style="background: none; border: none; color: #e74c3c; cursor: pointer; font-size: 12px;" onclick="deleteVehicle(${Number(v.id)})">Remove</button>
                        </li>
                    `).join('');
                }
            }
        })
        .catch(err => console.log('Error loading vehicles'));
}

function openResidentRecordDialog(id) {
    const dialog = document.getElementById(id);
    dialog.querySelector('form').reset();
    dialog.querySelector('[role="status"]').textContent = '';
    dialog.showModal();
}
function showAddFamilyMemberForm() { openResidentRecordDialog('resident-family-dialog'); }
function showAddVehicleForm() { openResidentRecordDialog('resident-vehicle-dialog'); }

async function saveResidentRecord(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const family = form.dataset.residentRecord === 'family';
    const fields = Object.fromEntries(new FormData(form));
    for (const field of Object.keys(fields)) fields[field] = fields[field].trim();
    if (family) fields.age = fields.age ? Number(fields.age) : null;
    const status = form.querySelector('[role="status"]');
    status.textContent = '';
    btn.disabled = true;
    try {
        const response = await fetch(family ? '/api/family-members' : '/api/vehicles', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(fields)
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        form.closest('dialog').close();
        (family ? loadFamilyMembers : loadVehicles)();
        showToast(family ? 'Family member added.' : 'Vehicle added.', 'success');
    } catch (error) {
        status.textContent = error.message || 'Could not save this record. Try again.';
    } finally {
        btn.disabled = false;
    }
}

const residentPendingDeletes = new Set();

async function removeResidentRecord(path, label, reload) {
    if (residentPendingDeletes.has(path)) return;
    residentPendingDeletes.add(path);
    try {
        const approved = await window.urvoicDialog.confirm({
            title: `Remove ${label}?`,
            message: `This ${label} will no longer appear in your household records.`,
            confirmLabel: 'Remove',
            cancelLabel: 'Keep record',
            destructive: true
        });
        if (!approved) return;
        const response = await fetch(path, {method: 'DELETE'});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        reload();
        showToast('Removed.', 'success');
    } catch (error) {
        showToast(error.message || `Could not remove this ${label}.`, 'error');
    } finally {
        residentPendingDeletes.delete(path);
    }
}
function deleteFamilyMember(id) {
    removeResidentRecord(`/api/family-members/${id}`, 'family member', loadFamilyMembers);
}
function deleteVehicle(id) {
    removeResidentRecord(`/api/vehicles/${id}`, 'vehicle', loadVehicles);
}

// --- Global Data State for Assignments ---
let maintenanceRequests = [];
let selectedProviderName = "";

// --- Data for Info Pages (Footer Links) ---
const pageData = {
    about: {
        title: "About Us",
        subtitle: "Building better communities together",
        content: `<p>Urvoic is dedicated to connecting neighbors, simplifying society management, and empowering local businesses. We believe that a strong community is built on communication and trust.</p><p>Founded in 2025, our mission is to provide a unified platform where residents can solve problems, admins can manage efficiently, and businesses can thrive.</p>
        <div class="founder-section">
            <img src="https://i.ibb.co/WJbPLz9/IMG-20251008-WA0001.jpg" alt="Prashant Mishra" class="founder-img">
            <h4 class="founder-name">Prashant Mishra</h4>
            <p class="founder-role">Founder & CEO</p>
        </div>`
    },
    contact: {
        title: "Contact Us",
        subtitle: "We'd love to hear from you",
        content: `<p>Have questions or need support? Reach out to us!</p>
                  <form onsubmit="submitResidentContact(event)" style="display:flex; flex-direction:column; gap:15px; max-width:400px;">
                    <input type="text" class="form-input" placeholder="Your Name" name="name" aria-label="Your name" maxlength="100" required>
                    <input type="email" class="form-input" placeholder="Your Email" name="email" aria-label="Your email" maxlength="120" required>
                    <textarea class="form-input" rows="4" placeholder="How can we help?" name="message" aria-label="Your message" maxlength="3000" required></textarea>
                    <button type="submit" class="form-submit-btn">Send Message</button>
                  </form>
                  <div style="margin-top:20px;">
                    <strong>Email:</strong> <a href="mailto:urvoiccontact@gmail.com">urvoiccontact@gmail.com</a><br>
                    <strong>Phone:</strong> <a href="tel:+918750416383">+91 87504 16383</a><br>
                    <strong>Alternate phone:</strong> <a href="tel:+918160697234">+91 81606 97234</a>
                  </div>`
    },
    help: {
        title: "Help Center",
        subtitle: "Frequently Asked Questions",
        content: `<div class="faq-list">
                    <div class="faq-item" onclick="this.classList.toggle('active')">
                        <div class="faq-question">How do I join my society? <span class="faq-icon">▼</span></div>
                        <div class="faq-answer">Simply click "Sign Up," select "Resident," and search for your society name. You'll need approval from your admin.</div>
                    </div>
                    <div class="faq-item" onclick="this.classList.toggle('active')">
                        <div class="faq-question">Is it free for residents? <span class="faq-icon">▼</span></div>
                        <div class="faq-answer">Yes! The core features for residents are completely free to use.</div>
                    </div>
                    <div class="faq-item" onclick="this.classList.toggle('active')">
                        <div class="faq-question">How can I register my business? <span class="faq-icon">▼</span></div>
                        <div class="faq-answer">Click on "For Businesses" in the menu, sign up, and fill in your business details to get listed.</div>
                    </div>
                  </div>`
    },
    privacy: {
        title: "Privacy Policy",
        subtitle: "Last updated: Nov 2025",
        content: `<p>Your privacy is important to us. This policy explains how we handle your data.</p><h3>1. Data Collection</h3><p>We collect information you provide directly to us, such as when you create an account, update your profile, or communicate with us.</p><h3>2. Use of Information</h3><p>We use your information to provide, maintain, and improve our services, and to communicate with you.</p>`
    },
    terms: {
        title: "Terms & Conditions",
        subtitle: "Rules for using Urvoic",
        content: `<p>By accessing Urvoic, you agree to be bound by these terms.</p><h3>1. User Conduct</h3><p>You agree to use the platform responsibly and respect other community members.</p><h3>2. Account Security</h3><p>You are responsible for safeguarding your account password and for any activities or actions under your account.</p>`
    },
    guidelines: {
        title: "Community Guidelines",
        subtitle: "Keeping our community safe",
        content: `<p>To ensure a positive experience for everyone, please follow these guidelines:</p><ul><li>Be respectful to your neighbors.</li><li>Do not spam or post irrelevant content.</li><li>Report any suspicious activity to your admin.</li></ul>`
    }
};

// --- View-Switching Logic ---
const residentDashboardView = document.getElementById('resident-dashboard-view');
const maintenanceView = document.getElementById('maintenance-view');


    initHomeLinkNav();
const reviewView = document.getElementById('review-view');
const visitorLogView = document.getElementById('visitor-log-view'); 
const paymentsView = document.getElementById('payments-view');
const announcementView = document.getElementById('announcement-view'); 
const residentsChatView = document.getElementById('residents-chat-view'); 
const individualChatView = document.getElementById('individual-chat-view'); 
const myProfileView = document.getElementById('my-profile-view'); // New
const pastActivitiesView = document.getElementById('past-activities-view'); // New
const infoView = document.getElementById('info-view');
const serviceProvidersView = document.getElementById('service-providers-view'); // NEW

function hideAllViews() {
    if(residentDashboardView) residentDashboardView.classList.remove('active-view');
    if(maintenanceView) maintenanceView.classList.remove('active-view');
    if(reviewView) reviewView.classList.remove('active-view');
    if(visitorLogView) visitorLogView.classList.remove('active-view'); 
    if(paymentsView) paymentsView.classList.remove('active-view');
    if(announcementView) announcementView.classList.remove('active-view');
    if(residentsChatView) residentsChatView.classList.remove('active-view'); 
    if(individualChatView) individualChatView.classList.remove('active-view'); 
    if(myProfileView) myProfileView.classList.remove('active-view'); // New
    if(pastActivitiesView) pastActivitiesView.classList.remove('active-view'); // New
    if(infoView) infoView.classList.remove('active-view');
    if(serviceProvidersView) serviceProvidersView.classList.remove('active-view'); // NEW
}

// --- Navigation Functions ---
function showDashboardPage() {
    navigateToView('resident-dashboard-view');
    loadActivityLogs();
}

function showMaintenancePage() {
    navigateToView('maintenance-view');
    loadResidentMaintenanceRequests();
}

function showReviewPage() {
    loadBusinessesForReview();
    loadPublicReviews();
    navigateToView('review-view');
}

function showVisitorLogPage() { 
    navigateToView('visitor-log-view');
    loadResidentVisitors();
}

function showPaymentsPage() { 
    navigateToView('payments-view');
    loadResidentPayments();
}

function showAnnouncementPage() { 
    navigateToView('announcement-view');
    loadResidentAnnouncements();
}

function showResidentsChatPage() {
    navigateToView('residents-chat-view');
    window.urvoicChat.loadRooms();
}

function showServiceProvidersPage() {
    navigateToView('service-providers-view');
    loadServiceProviders();
}

function loadResidentMaintenanceRequests() {
    renderPrivateRequests();
    renderPublicRequests();
    fetch('/api/maintenance-requests')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayResidentRequests(data.requests || []);
            }
        })
        .catch(err => console.log('Error loading requests'));
}

function displayResidentRequests(requests) {
    const container = document.getElementById('resident-requests-list');
    if (!container) return;
    
    if (requests.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No maintenance requests yet. Create one using the form above!</p>';
        return;
    }
    
    container.innerHTML = requests.map(r => {
        const statusClass = {
            'pending': 'status-pending',
            'assigned': 'status-assigned',
            'in_progress': 'status-progress',
            'resolved': 'status-resolved'
        }[r.status] || 'status-pending';
        
        const date = new Date(r.created_at);
        const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        
        return `
            <div class="request-card" data-id="${Number(r.id)}">
                <div class="request-header">
                    <h4>${escapeHtml(r.title)}</h4>
                    <div class="request-actions">
                        <span class="status-badge ${statusClass}">${escapeHtml((r.status || '').replace('_', ' '))}</span>
                        <button class="btn-delete-request" data-title="${escapeHtml(r.title)}" onclick="deleteMaintenanceRequest(${Number(r.id)}, this.dataset.title)" title="Delete request">
                            <i data-lucide="trash-2"></i>
                        </button>
                    </div>
                </div>
                <p class="request-desc">${escapeHtml(r.description)}</p>
                            ${renderContentPhoto(r.photo_url)}
                <div class="request-footer">
                    <span class="request-date">${escapeHtml(dateStr)}</span>
                    ${r.assigned_business_name ? `<span class="assigned-to">Assigned: ${escapeHtml(r.assigned_business_name)}</span>` : ''}
                </div>
            </div>
        `;
    }).join('');
    
    window.lucide?.createIcons();
}

async function deleteMaintenanceRequest(requestId, requestTitle) {
    const path = `/api/maintenance-requests/${requestId}`;
    if (residentPendingDeletes.has(path)) return;
    residentPendingDeletes.add(path);
    try {
        const approved = await window.urvoicDialog.confirm({
            title: 'Delete maintenance request?',
            message: `“${requestTitle || 'This request'}” will be permanently removed.`,
            confirmLabel: 'Delete request',
            cancelLabel: 'Keep request',
            destructive: true
        });
        if (!approved) return;
        const response = await fetch(path, {method: 'DELETE'});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        showToast('Request deleted successfully', 'success');
        loadResidentMaintenanceRequests();
    } catch (error) {
        showToast(error.message || 'Could not delete the request.', 'error');
    } finally {
        residentPendingDeletes.delete(path);
    }
}

function loadResidentVisitors() {
    fetch('/api/visitor-log')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayResidentVisitors(data.visitors || []);
            }
        })
        .catch(() => {
            document.getElementById('pending-requests-list').textContent = 'Could not load visitor requests. Reopen to retry.';
            document.getElementById('visitor-history-grid').textContent = 'Visitor history unavailable.';
        });
}

function renderResidentVisitorRequests(visitors) {
    const container = document.getElementById('pending-requests-list');
    if (!container) return;
    const pending = visitors.filter(visitor => !visitor.is_pre_approved && visitor.permission_status === 'pending');
    if (!pending.length) {
        container.textContent = 'No pending arrivals.';
        return;
    }
    container.replaceChildren(...pending.map(visitor => {
        const entry = document.createElement('article');
        entry.className = 'visitor-card';
        const title = document.createElement('strong');
        title.textContent = (visitor.visitor_name || 'Visitor') + ' · ' + (visitor.purpose || 'Arrival');
        entry.append(title);
        for (const [action, label] of [['allow', 'Allow entry'], ['deny', 'Decline']]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = action === 'allow' ? 'btn-primary' : 'btn-secondary';
            button.textContent = label;
            button.addEventListener('click', async () => {
                const buttons = [...entry.querySelectorAll('button')];
                buttons.forEach(item => { item.disabled = true; });
                try {
                    const response = await fetch('/api/visitor-log/' + visitor.id + '/permission', {
                        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action})
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.message);
                    showToast(result.message, 'success');
                    loadResidentVisitors();
                    window.dispatchEvent(new Event('urvoic:notifications'));
                } catch (error) {
                    showToast(error.message || 'Could not update the arrival.', 'error');
                    buttons.forEach(item => { item.disabled = false; });
                }
            });
            entry.append(button);
        }
        return entry;
    }));
}

function displayResidentVisitors(visitors) {
    renderResidentVisitorRequests(visitors);
    visitors = visitors.filter(visitor => visitor.permission_status !== 'pending' || visitor.is_pre_approved);
    const container = document.getElementById('visitor-history-grid') || document.getElementById('resident-visitors-list');
    if (!container) return;
    
    if (visitors.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No visitors recorded yet</p>';
        return;
    }
    
    container.innerHTML = visitors.map(v => {
        const date = v.entry_time ? new Date(v.entry_time) : null;
        const dateStr = date ? window.urvoicTimestamp(v.entry_time) : (v.expected_date ? `${v.expected_date} ${v.expected_time || ''}`.trim() : 'Awaiting check-in');
        const statusClass = ['approved','allowed','pre-approved'].includes(v.permission_status) ? 'status-approved' : (v.permission_status === 'pending' ? 'status-pending' : 'status-denied');
        const name = v.visitor_name || 'Visitor';
        
        return `
            <div class="visitor-card">
                <div class="visitor-info">
                    <div class="visitor-avatar">${escapeHtml(name.charAt(0).toUpperCase())}</div>
                    <div>
                        <div class="visitor-name">${escapeHtml(name)}</div>
                        <div class="visitor-detail">${escapeHtml(v.purpose || 'Visit')} | ${escapeHtml(dateStr)}</div>
                    </div>
                </div>
                <span class="visitor-status ${statusClass}">${escapeHtml(v.permission_status)}</span>
            </div>
        `;
    }).join('');
}

async function loadResidentPayments() {
    const pending = document.getElementById('pending-dues-list');
    const history = document.getElementById('payment-history-list');
    if (!pending || !history) return;
    const currency = new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR'});
    const calendarDate = new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium', timeZone: 'Asia/Kolkata'
    });
    const sections = [
        {container: pending, count: document.getElementById('pending-dues-count'), pending: true, empty: 'No pending society dues.'},
        {container: history, count: document.getElementById('payment-history-count'), pending: false, empty: 'No payments recorded yet.'}
    ];
    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const icon = name => {
        const node = document.createElement('i');
        node.dataset.lucide = name;
        node.setAttribute('aria-hidden', 'true');
        return node;
    };
    const formatDate = value => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '' : calendarDate.format(date);
    };

    function attachProofForm(item, card, actions) {
        const toggle = element('button', 'btn-secondary resident-payment-proof-open',
            item.proof?.status === 'rejected' ? 'Resubmit payment proof' : 'Send payment proof');
        toggle.type = 'button';
        const form = element('form', 'resident-payment-proof-form');
        form.id = 'resident-proof-form-' + item.id;
        form.hidden = true;
        toggle.setAttribute('aria-controls', form.id);
        toggle.setAttribute('aria-expanded', 'false');
        const fileLabel = element('label', '', 'Proof photo');
        const file = element('input', 'form-input');
        file.type = 'file';
        file.accept = 'image/jpeg,image/png,image/webp';
        file.required = true;
        fileLabel.append(file);
        const hint = element('small', '', 'JPEG, PNG or WebP up to 10 MB. Large photos are compressed automatically.');
        const noteLabel = element('label', '', 'Note (optional)');
        const note = element('textarea', 'form-input');
        note.rows = 2;
        note.maxLength = 500;
        note.placeholder = 'e.g. UPI reference or payment date';
        noteLabel.append(note);
        const feedback = element('p', 'resident-payment-proof-feedback');
        feedback.setAttribute('aria-live', 'polite');
        const buttons = element('div', 'resident-payment-proof-buttons');
        const submit = element('button', 'btn-primary', 'Submit proof');
        submit.type = 'submit';
        const cancel = element('button', 'btn-secondary', 'Cancel');
        cancel.type = 'button';
        buttons.append(submit, cancel);
        form.append(fileLabel, hint, noteLabel, feedback, buttons);

        function setOpen(open) {
            form.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
            if (open) file.focus();
            else toggle.focus();
        }

        toggle.addEventListener('click', () => setOpen(form.hidden));
        cancel.addEventListener('click', () => setOpen(false));
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (submit.disabled) return;
            const selected = file.files[0];
            if (!selected) return;
            submit.disabled = cancel.disabled = toggle.disabled = true;
            feedback.textContent = 'Preparing and sending proof…';
            try {
                const photo = await window.readUrvoicPhoto(selected);
                const response = await fetch('/api/payments/' + item.id + '/proof', {
                    method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({photo, note: note.value.trim()})
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message);
                showToast(result.message || 'Proof sent for review.', 'success');
                await loadResidentPayments();
                const updated = document.querySelector('[data-payment-id="' + Number(item.id) + '"] .resident-payment-proof-status');
                if (updated) {
                    updated.tabIndex = -1;
                    updated.focus();
                }
            } catch (error) {
                feedback.textContent = error.message || 'Could not send proof. Try again.';
            } finally {
                submit.disabled = cancel.disabled = toggle.disabled = false;
            }
        });
        actions.append(toggle);
        card.append(actions, form);
    }

    function makeBill(item, isPending) {
        const card = element('article', 'payment-card resident-payment-card');
        card.dataset.paymentId = Number(item.id);
        const proof = item.proof;
        const proofPending = proof?.status === 'submitted';
        const top = element('div', 'resident-payment-eyebrow');
        const ref = (item.payment_type === 'maintenance' ? 'Maintenance' : 'Society bill') + ' #' + item.id;
        const paid = ['paid', 'completed'].includes(item.status);
        const status = element('span', 'resident-payment-badge',
            proofPending ? 'Proof under review' : isPending ? 'Due' : paid ? 'Paid' : ({
                failed: 'Failed', cancelled: 'Cancelled', refunded: 'Refunded'
            }[item.status] || 'Recorded'));
        status.dataset.tone = isPending ? 'due' : paid ? 'paid' : 'neutral';
        top.append(element('span', 'resident-payment-reference', ref), status);
        const heading = element('div', 'resident-payment-heading');
        heading.append(element('h3', 'resident-payment-title', item.description || 'Society bill'),
            element('strong', 'resident-payment-amount', currency.format(item.amount)));

        const meta = element('div', 'resident-payment-meta');
        if (item.payee_name) {
            const payee = element('span', '', 'Payee: ' + item.payee_name);
            meta.append(payee);
        }
        const rawDate = item.paid_date || item.due_date;
        if (rawDate && formatDate(rawDate)) {
            const date = element('span', 'resident-payment-date');
            const time = element('time', '', formatDate(rawDate));
            time.dateTime = rawDate;
            date.append(icon('calendar-days'), document.createTextNode(item.paid_date ? 'Paid ' : 'Due '), time);
            meta.append(date);
        }
        card.append(top, heading);
        if (meta.childElementCount) card.append(meta);

        const actions = element('div', 'resident-payment-actions');
        if (item.photo_url) {
            const attachment = element('a', 'resident-payment-attachment');
            attachment.href = item.photo_url;
            attachment.target = '_blank';
            attachment.rel = 'noopener';
            attachment.append(icon('clipboard-list'), document.createTextNode('View attachment'));
            actions.append(attachment);
        }
        if (isPending && item.online_available && !proofPending) {
            const pay = element('button', 'btn-primary resident-payment-pay');
            pay.type = 'button';
            pay.append(icon('credit-card'), document.createTextNode('Pay now'));
            pay.addEventListener('click', () => payNow(item.id));
            actions.append(pay);
        } else if (isPending && !proofPending) {
            actions.append(element('span', 'resident-payment-unavailable', 'Online payment unavailable'));
        }

        if (proof) {
            const proofBox = element('div', 'resident-payment-proof-status');
            const label = {submitted: 'Proof sent to Admin', approved: 'Payment proof approved',
                rejected: 'Payment proof rejected'}[proof.status];
            if (label) proofBox.append(element('strong', '', label));
            if (proof.status === 'submitted') {
                proofBox.append(element('p', '', 'This bill will remain unpaid until Admin verifies your proof. Do not pay again while it is under review.'));
            }
            if (proof.note) proofBox.append(element('p', '', 'Your note: ' + proof.note));
            if (proof.review_note) proofBox.append(element('p', '', 'Admin note: ' + proof.review_note));
            if (proof.photo_url) {
                const receipt = element('a', 'resident-payment-attachment', 'View submitted proof');
                receipt.href = proof.photo_url;
                receipt.target = '_blank';
                receipt.rel = 'noopener';
                proofBox.append(receipt);
            }
            card.append(proofBox);
        }
        if (isPending && item.can_submit_proof && !proofPending) attachProofForm(item, card, actions);
        else if (actions.childElementCount) card.append(actions);
        return card;
    }

    for (const section of sections) section.container.setAttribute('aria-busy', 'true');
    try {
        const response = await fetch('/api/payments', {cache: 'no-store'});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        for (const section of sections) {
            const items = result.payments.filter(item => (item.status === 'pending') === section.pending);
            if (section.count) {
                section.count.textContent = String(items.length);
                section.count.hidden = false;
            }
            section.container.replaceChildren(...(items.length ? items.map(item => makeBill(item, section.pending))
                : [element('p', 'resident-empty', section.empty)]));
        }
        window.lucide?.createIcons();
    } catch {
        for (const section of sections) {
            if (section.count) section.count.hidden = true;
            section.container.replaceChildren(element('p', 'resident-empty',
                section.pending ? 'Could not load pending dues. Try reopening Payments & Bills.'
                    : 'Payment history is temporarily unavailable.'));
        }
    } finally {
        for (const section of sections) section.container.removeAttribute('aria-busy');
    }
}

async function payNow(paymentId) {
    try {
        await window.openUrvoicCheckout(paymentId, 'Society bill', loadResidentPayments);
    } catch (error) {
        showToast(error.message || 'Online payment unavailable.', 'error');
    }
}

function loadResidentAnnouncements() {
    window.urvoicAnnouncements.open();
}

let reviewTargetLoad = 0;
async function loadBusinessesForReview() {
    const category = document.getElementById('review-category').value;
    const select = document.getElementById('review-business-id');
    const next = ++reviewTargetLoad;
    select.disabled = true;
    select.replaceChildren(new Option(category ? 'Loading recipients…' : 'Choose a category first', ''));
    if (!category) return;
    try {
        const response = await fetch('/api/reviews/targets');
        const result = await response.json();
        if (next !== reviewTargetLoad) return;
        if (!response.ok || !result.success) throw new Error(result.message);
        const targets = result.targets.filter(target => target.category === category);
        select.replaceChildren(new Option(targets.length ? 'Choose a recipient' : 'No recipients available', ''),
            ...targets.map(target => new Option(target.name, String(target.id))));
        select.disabled = targets.length === 0;
    } catch (error) {
        if (next !== reviewTargetLoad) return;
        select.replaceChildren(new Option('Recipients could not load', ''));
        showToast(error.message || 'Could not load review recipients.', 'error');
    }
}

function loadServiceProviders() {
    fetch('/api/businesses')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayServiceProviders(data.businesses || []);
            }
        })
        .catch(err => console.log('Error loading service providers'));
}

function displayServiceProviders(providers) {
    const container = document.getElementById('service-providers-list');
    if (!container) return;
    
    const picker = document.getElementById('resident-provider-category');
    const priorSelection = picker.value;
    const categories = new Map(providers.map(provider => {
        const label = provider.business_category?.trim() || 'Other';
        return [label.toLowerCase(), label];
    }));
    picker.replaceChildren(new Option('All categories', ''), ...[...categories.entries()]
        .sort((left, right) => left[1].localeCompare(right[1]))
        .map(([value,label]) => new Option(label, value)));
    picker.value = categories.has(priorSelection) ? priorSelection : '';
    picker.disabled = categories.size === 0;
    if (providers.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No service providers available in your society</p>';
        return;
    }
    
    const categoryColors = {
        'electrician': 'tag-blue',
        'plumber': 'tag-orange',
        'tutor': 'tag-purple',
        'cleaner': 'tag-green',
        'carpenter': 'tag-brown'
    };
    
    container.innerHTML = providers.map(p => {
        const category = (p.business_category?.trim() || 'Other').toLowerCase();
        const tagClass = categoryColors[category] || 'tag-blue';
        return `
            <div class="provider-card" data-provider-category="${escapeHtml(category)}">
                <div class="provider-body">
                    <div class="provider-tag ${tagClass}">${escapeHtml(p.business_category || 'Service')}</div>
                    <h3 class="provider-name">${escapeHtml(p.business_name)}</h3>
                    <p class="provider-owner">Owner: ${escapeHtml(p.full_name || 'N/A')}</p>
                    <div class="provider-contact"><i data-lucide="phone"></i> ${escapeHtml(p.phone || 'N/A')}</div>
                </div>
                <div class="provider-footer">
                    <div class="provider-rating"><i data-lucide="star" fill="#ffc107" stroke="#ffc107"></i> ${p.average_rating ? Number(p.average_rating).toFixed(1) : 'N/A'}</div>
                    <button class="btn-assign" data-name="${escapeHtml(p.business_name)}" data-cat="${escapeHtml(p.business_category || 'Service')}" onclick="openAssignmentModal(${Number(p.id)}, this.dataset.name, this.dataset.cat)">Assign Work</button>
                </div>
            </div>
        `;
    }).join('');
    filterServices(picker.value);
    window.lucide?.createIcons();
}

function requestService(businessId, businessName) {
    showToast(`Requesting service from ${businessName}...`, 'success');
}

function openChat(groupName, groupId, restore = false) {
    const id = Number(groupId);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    navigateToView('individual-chat-view', !restore);
    if (!restore) window.history.replaceState({view:'individual-chat-view', chatGroupId:id, chatTitle:groupName}, '', location.pathname);
    window.urvoicChat.start(id,groupName);
}
function initChatInput() { window.urvoicChat.init(); }

function showMyProfilePage() {
    navigateToView('my-profile-view');
    loadMyProfileData();
}

async function showPastActivitiesPage() {
    navigateToView('past-activities-view');
    const grid = document.getElementById('past-activities-grid');
    grid.textContent = 'Loading activities…';
    try {
        const response = await fetch('/api/activity-logs?user_only=true');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        if (!result.activities.length) {
            grid.innerHTML = '<p class="resident-empty">No activity to show yet.</p>';
            return;
        }
        grid.innerHTML = result.activities.map(item => `<article class="resident-activity-row">
            <strong>${escapeHtml(item.action || 'Activity')}</strong>
            <span>${escapeHtml(item.description)}</span>
            <time>${escapeHtml(window.urvoicTimestamp(item.created_at))}</time>
        </article>`).join('');
    } catch (error) {
        grid.textContent = error.message || 'Activity could not load. Try again.';
    }
}
function navigateToRecentActivities() { showPastActivitiesPage(); }

function navigateToInfo(pageKey) {
    const data = pageData[pageKey];
    if (data) {
        document.getElementById('pageTitle').innerText = data.title;
        document.getElementById('pageSubtitle').innerText = data.subtitle;
        document.getElementById('pageContent').innerHTML = data.content;
        navigateToView('info-view');
    }
}

async function submitResidentContact(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
        const response = await fetch('/api/contact', {method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(Object.fromEntries(new FormData(form)))});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        showToast(result.message, 'success');
        form.reset();
    } catch (error) {
        showToast(error.message || 'Could not send. Use the listed support email.', 'error');
    } finally {
        submit.disabled = false;
    }
}
function navigateToHome() { showDashboardPage(); }

// --- Service Provider Filter ---
function filterServices(category) {
    const selected = String(category || '').toLowerCase();
    document.querySelectorAll('#service-providers-list .provider-card').forEach(item => {
        item.hidden = Boolean(selected && item.dataset.providerCategory !== selected);
    });
}

// --- Public/Private Request Toggle ---
function initRequestTypeToggle() {
    const toggle = document.getElementById('requestTypeToggle');
    if (!toggle) return;
    const buttons = toggle.querySelectorAll('.toggle-btn');
    const publicSection = document.getElementById('public-requests-section');
    const privateSection = document.getElementById('private-requests-section');
    
    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            if (btn.dataset.value === 'public') {
                publicSection.style.display = 'block';
                privateSection.style.display = 'none';
            } else {
                publicSection.style.display = 'none';
                privateSection.style.display = 'block';
                renderPrivateRequests();
            }
        });
    });
}

function renderPrivateRequests() {
    const grid = document.getElementById('private-requests-grid');
    
    fetch('/api/maintenance-requests?type=private')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const myReqs = data.requests || [];
                
                if (myReqs.length === 0) {
                    grid.innerHTML = '<p style="text-align:center; color:var(--muted); padding:20px;">No private requests yet.</p>';
                    return;
                }
                
                grid.innerHTML = myReqs.map(req => `
                    <div class="request-card">
                        <div class="request-header">
                            <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;">P</div>
                            <div>
                                <span class="request-user">Your Request</span>
                                <span class="request-flat">${escapeHtml(req.title)}</span>
                            </div>
                            <span class="request-status status-${escapeHtml(req.status || 'pending')}">${escapeHtml(req.status || 'Pending')}</span>
                        </div>
                        <div class="request-body">
                            <p>${escapeHtml(req.description)}</p>
                            ${renderContentPhoto(req.photo_url)}
                        </div>
                        <div class="request-actions">
                            ${req.assigned_business_name ? `<span style="font-size:12px; color:var(--brand);">Assigned to: ${escapeHtml(req.assigned_business_name)}</span>` : '<span style="font-size:12px; color:var(--muted);">Not assigned</span>'}
                        </div>
                    </div>
                `).join('');
            }
        })
        .catch(err => console.log('Error loading private requests'));
}

function renderPublicRequests() {
    const grid = document.getElementById('public-requests-grid');
    
    fetch('/api/maintenance-requests?type=public')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const publicReqs = data.requests || [];
                
                if (publicReqs.length === 0) {
                    grid.innerHTML = '<p style="text-align:center; color:var(--muted); padding:20px;">No public requests yet.</p>';
                    return;
                }
                
                grid.innerHTML = publicReqs.map(req => {
                    const date = new Date(req.created_at);
                    const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
                    return `
                        <div class="request-card">
                            <div class="request-header">
                                <div class="profile-pic-placeholder-sm" style="background-color: #eaf2ff;">R</div>
                                <div>
                                    <span class="request-user">Flat ${escapeHtml(req.flat_number || 'N/A')}</span>
                                    <span class="request-flat">${escapeHtml(dateStr)}</span>
                                </div>
                                <span class="request-status status-${escapeHtml(req.status || 'pending')}">${escapeHtml((req.status || 'Open').replace('_', ' '))}</span>
                            </div>
                            <div class="request-body">
                                <h4>${escapeHtml(req.title)}</h4>
                                <p>${escapeHtml(req.description)}</p>
                            ${renderContentPhoto(req.photo_url)}
                            </div>
                            <div class="request-actions">
                                ${req.engaged ? '<span style="font-size:12px; color:var(--brand);">Engaged</span>' : ''}
                            </div>
                        </div>
                    `;
                }).join('');
                window.lucide?.createIcons();
            }
        })
        .catch(err => console.log('Error loading public requests'));
}

function renderContentPhoto(url) {
    return url ? `<img class="content-photo" src="${escapeHtml(url)}" alt="Attached photo" loading="lazy">` : '';
}

function loadPublicReviews() {
    const grid = document.getElementById('public-reviews-grid');
    if (!grid) return;
    
    fetch('/api/reviews')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const reviews = data.reviews || [];
                
                if (reviews.length === 0) {
                    grid.innerHTML = '<p style="text-align:center; color:var(--muted); padding:20px;">No reviews yet. Be the first to share your feedback!</p>';
                    return;
                }
                
                grid.innerHTML = reviews.map(r => {
                    const date = new Date(r.created_at);
                    const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                    const stars = '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating);
                    return `
                        <div class="review-card">
                            <div class="review-header">
                                <div class="profile-pic-placeholder-sm">R</div>
                                <div>
                                    <span class="review-user">${escapeHtml(r.reviewer_name || "Resident")} · ${escapeHtml(r.target_name || "")}</span>
                                    <span class="review-date">${dateStr}</span>
                                </div>
                            </div>
                            <div class="review-rating" style="color: var(--orange); font-size: 16px;">${stars}</div>
                            <div class="review-body">
                                <p>${escapeHtml(r.review_text)}</p>
                                ${renderContentPhoto(r.photo_url)}
                            </div>
                            ${r.business_comment ? `<div class="review-reply"><strong>Business Reply:</strong> ${escapeHtml(r.business_comment)}</div>` : ''}
                        </div>
                    `;
                }).join('');
            }
        })
        .catch(err => console.log('Error loading reviews'));
}

// --- Assignment Modal Logic ---
let selectedBusinessId = null;

function openAssignmentModal(businessId, providerName, type) {
    selectedBusinessId = businessId;
    selectedProviderName = providerName;
    document.getElementById('modal-provider-name').innerText = providerName;
    
    const list = document.getElementById('modal-request-list');
    const emptyMsg = document.getElementById('empty-state-msg');
    list.innerHTML = '<p style="text-align:center;color:#999;">Loading your private requests...</p>';
    emptyMsg.style.display = 'none';
    
    fetch('/api/maintenance-requests?type=private')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const myReqs = (data.requests || []).filter(r => 
                    r.request_type === 'private' && !r.assigned_business_id
                );
                
                if (myReqs.length === 0) {
                    list.innerHTML = '';
                    emptyMsg.style.display = 'block';
                } else {
                    list.innerHTML = '';
                    emptyMsg.style.display = 'none';
                    myReqs.forEach(req => {
                        const div = document.createElement('label');
                        div.className = 'selection-label';
                        div.innerHTML = `
                            <input type="radio" name="jobId" value="${Number(req.id)}" class="selection-radio">
                            <div>
                                <div style="font-weight:600; font-size:14px;">${escapeHtml(req.title)}</div>
                                <div style="font-size:12px; color:#666;">${escapeHtml(req.description ? req.description.substring(0, 50) + '...' : '')}</div>
                            </div>
                        `;
                        list.appendChild(div);
                    });
                }
            }
        })
        .catch(err => {
            list.innerHTML = '<p style="color:#999;">Error loading requests</p>';
        });
    
    document.getElementById('assignment-modal').classList.add('active');
}

function closeAssignmentModal() {
    document.getElementById('assignment-modal').classList.remove('active');
}

function confirmAssignment() {
    const selected = document.querySelector('input[name="jobId"]:checked');
    if (!selected) {
        showToast("Please select a request first", "error");
        return;
    }
    
    if (!selectedBusinessId) {
        showToast("No business selected", "error");
        return;
    }
    
    const requestId = selected.value;
    
    fetch(`/api/maintenance-requests/${requestId}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: selectedBusinessId })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            closeAssignmentModal();
            showToast(`Work assigned to ${selectedProviderName}!`, "success");
            loadResidentMaintenanceRequests();
        } else {
            showToast(data.message || "Failed to assign work", "error");
        }
    })
    .catch(err => {
        showToast("Error assigning work", "error");
    });
}

// --- Search Functions ---
function focusSearch() {
    showDashboardPage();
    const searchInput = document.getElementById('heroSearchInput');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => { searchInput.focus(); }, 300);
}

function handleSearch() {
    const searchInput = document.getElementById('heroSearchInput');
    const query = searchInput.value.toLowerCase().trim();
    
    if (query.includes('maintenance') || query.includes('wrench')) {
        showMaintenancePage();
    } else if (query.includes('review') || query.includes('star')) {
        showReviewPage();
    } else if (query.includes('visitor') || query.includes('guest')) {
        showVisitorLogPage();
    } else if (query.includes('payment') || query.includes('bill')) {
        showPaymentsPage();
    } else if (query.includes('announcement') || query.includes('notice')) {
        showAnnouncementPage();
    } else if (query.includes('chat') || query.includes('group')) {
        showResidentsChatPage();
    } else if (query.includes('service') || query.includes('provider')) {
        showServiceProvidersPage();
    } else {
        showToast('No service found for "' + query + '"', 'error');
    }
}


// --- Form Submission Logic ---
async function handleFormSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    if (!button || button.disabled) return;
    button.disabled = true;
    try {
        const category = form.querySelector('#category');
        const reviewCategory = form.querySelector('#review-category');
        const scope = document.querySelector('#maintenanceScopeToggle .toggle-btn.active')?.dataset.value;
        let target;
        let body;
        if (category && scope) {
            const isPublic = scope === 'society';
            target = '/api/maintenance-requests';
            body = {title: category.selectedOptions[0]?.textContent.trim(), description: form.querySelector('#description').value.trim(),
                request_type: isPublic ? 'public' : 'private', is_public: isPublic,
                photo: await window.readUrvoicPhoto(form.querySelector('#upload')?.files[0])};
        } else if (reviewCategory) {
            const rating = Number(form.querySelector('#starRatingInput')?.value);
            const recipient = Number(form.querySelector('#review-business-id')?.value);
            if (!rating || !recipient) throw new Error('Choose a recipient and a star rating.');
            target = '/api/reviews';
            body = {rating, target_id: recipient, review_text: form.querySelector('#review-description').value,
                photo: await window.readUrvoicPhoto(form.querySelector('#review-upload')?.files[0])};
        } else {
            throw new Error('This form is unavailable.');
        }
        const response = await fetch(target, {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        showToast(result.message, 'success');
        form.reset();
        if (reviewCategory) {
            paintResidentStars(form.querySelector('#reviewStarRating'), 0);
            loadBusinessesForReview();
            loadPublicReviews();
        } else {
            loadResidentMaintenanceRequests();
        }
        loadActivityLogs();
    } catch (error) {
        showToast(error.message || 'Could not save. Try again.', 'error');
    } finally {
        button.disabled = false;
    }
}

function showToast(message, type) {
    window.urvoicToast(message, type);
}

// --- RATING SCRIPT (Dashboard) ---
function initRating() {
}

// --- REVIEW FORM STAR SCRIPT ---
function initReviewStars() {
    const container = document.getElementById('reviewStarRating');
    container?.addEventListener('click', event => {
        const button = event.target.closest('button[data-value]');
        if (!button) return;
        document.getElementById('starRatingInput').value = button.dataset.value;
        paintResidentStars(container, Number(button.dataset.value));
    });
}

// --- Announcement Mark as Read/Unread Script ---
function initAnnouncementButtons() {
    const feed = document.querySelector('.announcement-feed');
    if (!feed) return;
    
    feed.addEventListener('click', function(e) {
        if (e.target.classList.contains('btn-mark-read')) {
            const button = e.target;
            const card = button.closest('.announcement-card');
            
            if (card.classList.contains('is-read')) {
                card.classList.remove('is-read');
                button.textContent = 'Mark as Read';
            } else {
                card.classList.add('is-read');
                button.textContent = 'Mark as Unread';
            }
        }
    });
}

// --- NEW: Inline Profile Edit Logic ---
function initProfileEdit() {
    window.installUrvoicProfileEdit();
}


// --- LOGOUT ---
function initLogout() {
    document.querySelector('.btn-logout')?.addEventListener('click', event => {
        event.preventDefault();
        void showLogoutConfirmation();
    });
}

// --- Socket.IO for Real-Time Updates ---
let currentVisitorId = null;

function initSocketIO() {
    if (typeof io !== 'undefined') {
        const socket = io();

    socket.on('gate_status_changed', () => window.dispatchEvent(new Event('urvoic:notifications')));
    socket.on('notification', notice => {
        if (notice?.type !== 'payment_proof_reviewed') return;
        window.dispatchEvent(new Event('urvoic:notifications'));
        if (paymentsView?.classList.contains('active-view') &&
                !document.querySelector('.resident-payment-proof-form:not([hidden]), dialog[open]')) {
            loadResidentPayments();
        }
    });
    socket.on('admin_promotion', () => window.dispatchEvent(new Event('urvoic:notifications')));
    window.urvoicChat.attachSocket(socket);
        
        socket.on('connect', function() {
            window.dispatchEvent(new Event('urvoic:notifications'));
            console.log('Socket.IO connected');
            if (window.currentUserId) {
                socket.emit('join_user_room', { user_id: window.currentUserId });
            }
        });
        
        socket.on('request_status_update', function(data) {
            console.log('Received status update:', data);
            if (currentView === 'maintenance-view') {
                loadResidentMaintenanceRequests();
            }
            addResidentNotification('Maintenance Update', `Request "${data.title}" status changed to ${data.status.replace('_', ' ')}`);
        });
        
        socket.on('visitor_arrived', function(data) {
            console.log('Visitor arrived notification:', data);
            showToast(`Your visitor ${data.visitor_name} has arrived!`, 'success');
            addResidentNotification('Visitor Arrived', data.message);
            if (currentView === 'visitor-log-view') {
                loadResidentVisitors();
            }
        });
        
        // --- THIS PART IS NEW: Open Modal on Request ---
        socket.on('new_visitor_pending', function(data) {
            console.log('New visitor pending:', data);
            currentVisitorId = data.visitor_id;
            
            // Populate Modal Data
            const nameEl = document.getElementById('req-visitor-name');
            const purposeEl = document.getElementById('req-visitor-purpose');
            const guardEl = document.getElementById('req-guard-name');
            
            if (nameEl) nameEl.textContent = data.visitor_name;
            if (purposeEl) purposeEl.textContent = data.purpose;
            if (guardEl) guardEl.textContent = data.guard_name;
            
            // Show Modal
            const modal = document.getElementById('visitor-request-modal');
            if (modal) modal.classList.add('active');
            
            showToast(`Visitor ${data.visitor_name} is at the gate`, 'success');
            window.dispatchEvent(new Event('urvoic:notifications'));
            if (currentView === 'visitor-log-view') loadResidentVisitors();
        });
    }
}

// --- ADD THIS FUNCTION: Handle Allow/Deny Click ---
function respondToVisitor(action) {
    if(!currentVisitorId) return;

    fetch(`/api/visitor-log/${currentVisitorId}/permission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: action })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            const modal = document.getElementById('visitor-request-modal');
            if (modal) modal.classList.remove('active');
            showToast(`Visitor ${action === 'allow' ? 'Allowed' : 'Denied'}`, 'success');
            loadResidentVisitors();
            window.dispatchEvent(new Event('urvoic:notifications'));
        } else {
            showToast('Error updating status', 'error');
        }
    });
}

// --- SIDEBAR & NOTIFICATION SCRIPT ---
document.addEventListener('DOMContentLoaded', function() {
    initLogout();

    document.querySelectorAll('[data-resident-record]').forEach(form => form.addEventListener('submit', saveResidentRecord));
    initChatInput();
    loadMyProfileData();
    initSocketIO();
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
            const isOpen = sidebar && sidebar.classList.contains('is-open');
            closeAllPanels(); // Close all panels first
            if (!isOpen) {
                sidebar.classList.add('is-open');
                sidebarOverlay.classList.add('active');
                hamburgerBtn.classList.add('is-active');
            }
        });
    }
    if (sidebarOverlay) { 
        sidebarOverlay.addEventListener('click', closeAllPanels); 
    }
    
    // Notification Toggle
    const notifBtn = document.querySelector('[aria-label="Notifications"]');
    if (notifBtn) {
        notifBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleNotifications();
        });
    }
    if (notificationOverlay) { 
        notificationOverlay.addEventListener('click', closeAllPanels); 
    }
    
    // --- Privacy Toggle Script ---
    const privacyToggle = document.getElementById('privacyToggle');
    if (privacyToggle) {
        const buttons = privacyToggle.querySelectorAll('.toggle-btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                buttons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
    }
    
    // --- Maintenance Scope Toggle Script ---
    const maintenanceScopeToggle = document.getElementById('maintenanceScopeToggle');
    if (maintenanceScopeToggle) {
        const buttons = maintenanceScopeToggle.querySelectorAll('.toggle-btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                buttons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
    }
    
    // --- Visitor Page Toggle Script ---
    const visitorToggle = document.getElementById('visitorToggle');
    if (visitorToggle) {
        const buttons = visitorToggle.querySelectorAll('.toggle-btn');
        const contents = document.querySelectorAll('.visitor-form-content');
        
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

    // --- Initialize all functions that were in body.onload ---
    initRating();
    initReviewStars();
    document.getElementById('review-category')?.addEventListener('change', loadBusinessesForReview);
    initAnnouncementButtons();
    initProfileEdit();
    initRequestTypeToggle();
    initRatingStars();

    initBackButtonHandling();
    initHomeLinkNav();

    initResidentNotifications();
    loadActivityLogs();
    window.lucide?.createIcons();
});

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


function initResidentNotifications() {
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

function addResidentActivity(text) {
    const list = document.querySelector('.activity-list');
    if (!list) return;
    const time = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const li = document.createElement('li');
    li.innerHTML = `<i data-lucide="check-circle" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(text)}</span><span class="activity-timestamp">${escapeHtml(time)}</span>`;
    list.insertBefore(li, list.firstChild);
    lucide.createIcons({nodes: [li.querySelector('i')]});
}

function addResidentNotification(title, message) {
    const list = document.getElementById('resident-notification-list');
    if (!list) return;
    const li = document.createElement('li');
    li.style.cssText = 'padding: 12px; border-bottom: 1px solid var(--glass); cursor: pointer;';
    li.innerHTML = `<strong>${escapeHtml(title)}</strong><br><small style="color: var(--muted);">${escapeHtml(message)}</small>`;
    list.insertBefore(li, list.firstChild);
}



document.getElementById('visitor-preapproval-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
        const response = await fetch('/api/visitor-log/pre-approve', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(Object.fromEntries(new FormData(form))),
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        form.reset();
        window.urvoicToast(result.message, 'success');
        loadResidentVisitors();
    } catch (error) {
        window.urvoicToast(error.message || 'Could not pre-approve this visitor.', 'error');
    } finally {
        button.disabled = false;
    }
});
