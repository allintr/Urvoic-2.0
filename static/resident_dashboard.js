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
    if (viewId !== 'individual-chat-view' && currentChatGroupId) {
        clearInterval(chatRefreshInterval);
        residentSocket?.emit('leave_chat_group', {group_id: currentChatGroupId});
        currentChatGroupId = null;
    }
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
                const list = document.querySelector('.activity-list');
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

function initRatingStars() {
    const ratingContainer = document.getElementById('urvoic-rating');
    if (!ratingContainer) return;
    const ratingMsg = document.getElementById('rating-message');
    
    const messages = {
        1: "We'll work hard to improve.",
        2: "Thank you for your feedback.",
        3: "Thank you! We aim for better.",
        4: "Great! We are close to perfect.",
        5: "Fantastic! Your 5-star rating makes our day!"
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
                if (ratingMsg) ratingMsg.textContent = messages[clickedRating];
                
                fetch('/api/rating', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ rating: clickedRating })
                })
                .then(res => res.json())
                .then(data => {
                    if (data.success) {
                        showToast('Thank you for your rating!', 'success');
                        if (ratingMsg) ratingMsg.textContent = 'Thank you for rating Urvoic!';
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

function showAddFamilyMemberForm() {
    const name = prompt('Family member name:');
    if (!name) return;
    const relationship = prompt('Relationship (e.g., Wife, Son, Daughter, Mother):');
    if (!relationship) return;
    const age = prompt('Age (optional):');
    const phone = prompt('Phone (optional):');
    
    fetch('/api/family-members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            name: name,
            relationship: relationship,
            age: age ? parseInt(age) : null,
            phone: phone || null
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Family member added!', 'success');
            loadFamilyMembers();
        } else {
            showToast(data.message || 'Failed to add family member', 'error');
        }
    });
}

function deleteFamilyMember(memberId) {
    if (!confirm('Remove this family member?')) return;
    fetch(`/api/family-members/${memberId}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Family member removed!', 'success');
                loadFamilyMembers();
            }
        });
}

function showAddVehicleForm() {
    const type = prompt('Vehicle Type (Car/Bike/Scooter):');
    if (!type) return;
    const number = prompt('Vehicle Number (Plate):');
    if (!number) return;
    const model = prompt('Model (optional):');
    const color = prompt('Color (optional):');
    
    fetch('/api/vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            vehicle_type: type,
            vehicle_number: number,
            vehicle_model: model || null,
            vehicle_color: color || null
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Vehicle added!', 'success');
            loadVehicles();
        } else {
            showToast(data.message || 'Failed to add vehicle', 'error');
        }
    });
}

function deleteVehicle(vehicleId) {
    if (!confirm('Remove this vehicle?')) return;
    fetch(`/api/vehicles/${vehicleId}`, { method: 'DELETE' })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Vehicle removed!', 'success');
                loadVehicles();
            }
        });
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
                  <form onsubmit="handleFormSubmit(event, 'Message Sent!')" style="display:flex; flex-direction:column; gap:15px; max-width:400px;">
                    <input type="text" class="form-input" placeholder="Your Name" required>
                    <input type="email" class="form-input" placeholder="Your Email" required>
                    <textarea class="form-input" rows="4" placeholder="How can we help?" required></textarea>
                    <button type="submit" class="form-submit-btn">Send Message</button>
                  </form>
                  <div style="margin-top:20px;">
                    <strong>Email:</strong> support@urvoic.com<br>
                    <strong>Phone:</strong> +91 123 456 7890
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
    renderPublicRequests();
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
    loadResidentChatGroups();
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

function deleteMaintenanceRequest(requestId, requestTitle) {
    if (!confirm(`Are you sure you want to delete "${requestTitle}"?`)) {
        return;
    }
    
    fetch(`/api/maintenance-requests/${requestId}`, {
        method: 'DELETE'
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Request deleted successfully', 'success');
            loadResidentMaintenanceRequests();
        } else {
            showToast(data.message || 'Failed to delete request', 'error');
        }
    })
    .catch(err => {
        showToast('Error deleting request', 'error');
    });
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
        const statusClass = v.permission_status === 'approved' || v.permission_status === 'allowed' ? 'status-approved' : (v.permission_status === 'pending' ? 'status-pending' : 'status-denied');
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
    try {
        const response = await fetch('/api/payments');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        for (const [container, items, empty] of [
            [pending, result.payments.filter(item => item.status === 'pending'), 'No pending society dues.'],
            [history, result.payments.filter(item => item.status !== 'pending'), 'No completed payments yet.']
        ]) {
            const cards = items.map(item => {
                const card = document.createElement('article');
                card.className = 'payment-card';
                const info = document.createElement('div');
                info.className = 'payment-info';
                const title = document.createElement('h4');
                title.textContent = item.description || 'Society bill';
                const detail = document.createElement('p');
                const date = item.paid_date ? 'Paid ' + window.urvoicTimestamp(item.paid_date) :
                    (item.due_date ? 'Due ' + item.due_date : '');
                detail.textContent = ['Bill #' + item.id, item.payee_name, date].filter(Boolean).join(' · ');
                info.append(title, detail);
                const amount = document.createElement('strong');
                amount.textContent = currency.format(item.amount);
                card.append(info, amount);
                if (item.photo_url) {
                    const photo = document.createElement('a');
                    photo.href = item.photo_url;
                    photo.target = '_blank';
                    photo.rel = 'noopener';
                    photo.textContent = 'View attachment';
                    card.append(photo);
                }
                if (item.online_available) {
                    const pay = document.createElement('button');
                    pay.type = 'button';
                    pay.className = 'btn-pay';
                    pay.textContent = 'Pay now';
                    pay.addEventListener('click', () => payNow(item.id));
                    card.append(pay);
                }
                return card;
            });
            if (!cards.length) {
                const notice = document.createElement('p');
                notice.textContent = empty;
                cards.push(notice);
            }
            container.replaceChildren(...cards);
        }
    } catch (error) {
        pending.textContent = error.message || 'Could not load pending dues.';
        history.textContent = 'Payment history is unavailable.';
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

function displayBusinessesForReview(businesses) {
    const selectEl = document.getElementById('review-business-id');
    if (selectEl) {
        if (businesses.length === 0) {
            selectEl.innerHTML = '<option value="">No businesses in your society yet</option>';
        } else {
            selectEl.innerHTML = businesses.map(b =>
                `<option value="${Number(b.id)}">${escapeHtml(b.business_name)} (${escapeHtml(b.business_category || 'Service')})</option>`
            ).join('');
        }
    }

    const container = document.getElementById('businesses-review-list');
    if (!container) return;
    
    if (businesses.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No businesses available for review</p>';
        return;
    }
    
    container.innerHTML = businesses.map(b => {
        const bName = b.business_name || 'Business';
        return `
        <div class="business-card" data-name="${escapeHtml(bName)}" onclick="openReviewModal(${Number(b.id)}, this.dataset.name)">
            <div class="business-avatar">${escapeHtml(bName.charAt(0).toUpperCase())}</div>
            <div class="business-info">
                <div class="business-name">${escapeHtml(bName)}</div>
                <div class="business-category">${escapeHtml(b.business_category || 'Service')}</div>
            </div>
            <div class="business-rating">
                <i data-lucide="star" class="star-filled"></i>
                <span>${b.average_rating ? Number(b.average_rating).toFixed(1) : 'N/A'}</span>
            </div>
        </div>
    `;}).join('');
    window.lucide?.createIcons();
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
        const category = (p.business_category || 'other').toLowerCase();
        const tagClass = categoryColors[category] || 'tag-blue';
        return `
            <div class="provider-card category-${escapeHtml(category.replace(/[^a-z0-9-]/g, '-'))}">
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
    window.lucide?.createIcons();
}

function requestService(businessId, businessName) {
    showToast(`Requesting service from ${businessName}...`, 'success');
}

function loadResidentChatGroups() {
    fetch('/api/chat-groups/society')
        .then(res => res.json())
        .then(data => {
            if (!data.success) throw new Error(data.message);
            displayResidentChatGroups(data.groups || []);
        })
         .catch(error => {
            document.getElementById('chat-groups-list').textContent = error.message || 'Chat groups could not load. Reopen chat to try again.';
        });
}

function displayResidentChatGroups(groups) {
    const container = document.getElementById('chat-groups-list');
    if (!container) return;
    
    if (groups.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No chat groups yet</p>';
        return;
    }
    
    container.innerHTML = groups.map(g => `
        <div class="chat-list-item" data-name="${escapeHtml(g.name)}" onclick="openChat(this.dataset.name, ${Number(g.id)})">
            <div class="chat-icon" style="background-color: ${g.group_type === 'society' ? 'var(--green-bg)' : 'var(--blue-bg)'}; color: ${g.group_type === 'society' ? 'var(--brand)' : 'var(--blue)'};">
                <i data-lucide="${g.group_type === 'society' ? 'users' : 'message-circle'}"></i>
            </div>
            <div class="chat-info">
                <div class="chat-group-name">${escapeHtml(g.name)}</div>
                <div class="chat-last-message">${escapeHtml(g.last_message || 'Start the conversation!')}</div>
            </div>
            <div class="chat-meta">
                <div class="chat-time">${g.last_time ? escapeHtml(getTimeAgo(new Date(g.last_time))) : ''}</div>
            </div>
        </div>
    `).join('');
    window.lucide?.createIcons();
}

let currentChatGroupId = null;
let residentSocket = null;
let chatRefreshInterval = null;

function openChat(groupName, groupId) {
    currentChatGroupId = groupId;
    navigateToView('individual-chat-view');
    document.getElementById('chatGroupName').innerText = groupName;
    loadChatMessages(groupId);
    residentSocket?.emit('join_chat_group', {group_id: groupId});
    
    if (chatRefreshInterval) clearInterval(chatRefreshInterval);
    chatRefreshInterval = setInterval(() => loadChatMessages(groupId), 5000);
}

function loadChatMessages(groupId) {
    fetch(`/api/chat-groups/${groupId}/messages`)
        .then(res => res.json())
        .then(data => {
            if (data.success && currentChatGroupId === groupId) displayChatMessages(data.messages || []);
        })
        .catch(err => console.log('Error loading messages'));
}

function displayChatMessages(messages) {
    const container = document.getElementById('chat-messages-container');
    if (!container) return;
    
    if (messages.length === 0) {
        container.innerHTML = '<p style="text-align:center;color:#999;padding:30px;">No messages yet. Start the conversation!</p>';
        return;
    }
    
    const shouldScroll = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
    container.innerHTML = messages.map(m => {
        const isOwn = m.is_mine ?? (m.sender_id === window.currentUserId);
        const time = new Date(m.created_at);
        const timeStr = time.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
        
        return `
            <div class="chat-message ${isOwn ? 'sent' : 'received'}">
                ${!isOwn ? `<div class="message-sender"><img class="chat-person-avatar" src="${escapeHtml(m.avatar_url || "/static/urvoic-mark.png")}" alt="" onerror="this.onerror=null;this.src='/static/urvoic-mark.png'">${escapeHtml(m.sender_name)}</div>` : ''}
                <div class="message-bubble">
                    <div class="message-text">${escapeHtml(m.message)}</div>
                    <span class="message-time">${escapeHtml(timeStr)}</span>
                </div>
            </div>
        `;
    }).join('');
    
    if (shouldScroll) container.scrollTop = container.scrollHeight;
}

function sendChatMessage() {
    const input = document.getElementById('chatInput');
    if (!input || input.dataset.sending || !currentChatGroupId) return;
    
    const content = input.value.trim();
    if (!content) return;
    input.dataset.sending = 'true';
    
    fetch(`/api/chat-groups/${currentChatGroupId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            input.value = '';
            loadChatMessages(currentChatGroupId);
        } else {
            showToast(data.message || 'Failed to send message', 'error');
        }
    })
    .catch(() => showToast('Error sending message', 'error'))
    .finally(() => { delete input.dataset.sending; });
}

function initChatInput() {
    const input = document.getElementById('chatInput');
    const sendBtn = document.getElementById('sendChatBtn');
    
    if (input) {
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendChatMessage();
            }
        });
    }
    
    if (sendBtn) {
        sendBtn.addEventListener('click', sendChatMessage);
    }
}

function closeChatView() {
    if (chatRefreshInterval) {
        clearInterval(chatRefreshInterval);
        chatRefreshInterval = null;
    }
    currentChatGroupId = null;
    showResidentsChatPage();
}

function showMyProfilePage() {
    navigateToView('my-profile-view');
    loadMyProfileData();
}

function showPastActivitiesPage() { // New
    hideAllViews();
    pastActivitiesView.classList.add('active-view');
    window.scrollTo(0, 0);
}

function navigateToRecentActivities() { // New
    showDashboardPage();
    document.getElementById('community-snapshot-section')?.scrollIntoView({ behavior: 'smooth' });
}

function navigateToInfo(pageKey) {
    hideAllViews();
    const data = pageData[pageKey];
    if (data) {
        document.getElementById('pageTitle').innerText = data.title;
        document.getElementById('pageSubtitle').innerText = data.subtitle;
        document.getElementById('pageContent').innerHTML = data.content;
        infoView.classList.add('active-view');
        window.scrollTo(0, 0);
    }
}

function navigateToHome() { showDashboardPage(); }

// --- Service Provider Filter ---
function filterServices(category) {
    const buttons = document.querySelectorAll('.filter-pill');
    buttons.forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');

    const items = document.querySelectorAll('.provider-card');
    items.forEach(item => {
        if (category === 'all') {
            item.style.display = 'flex';
        } else {
            if (item.classList.contains('category-' + category)) {
                item.style.display = 'flex';
            } else {
                item.style.display = 'none';
            }
        }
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
            form.querySelectorAll('#reviewStarRating .selected').forEach(star => {
                star.classList.remove('selected');
                star.style.fill = '';
                star.style.stroke = '';
            });
            loadBusinessesForReview();
            loadPublicReviews();
        } else {
            loadResidentMaintenanceRequests();
            renderPublicRequests();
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
    const starContainer = document.getElementById('reviewStarRating');
    if (!starContainer) return;
    const ratingInput = document.getElementById('starRatingInput');

    function setupStarListeners() {
        const stars = starContainer.querySelectorAll('svg');
        if (stars.length === 0) {
            setTimeout(setupStarListeners, 100);
            return;
        }
        
        stars.forEach((star, idx) => {
            star.style.cursor = 'pointer';
            star.addEventListener('click', () => {
                const rating = idx + 1;
                if (ratingInput) ratingInput.value = rating;
                stars.forEach((s, i) => {
                    if (i < rating) {
                        s.setAttribute('fill', '#ff8c00');
                        s.setAttribute('stroke', '#ff8c00');
                    } else {
                        s.setAttribute('fill', 'none');
                        s.setAttribute('stroke', '#ccc');
                    }
                });
            });
            star.addEventListener('mouseover', () => {
                stars.forEach((s, i) => {
                    if (i <= idx) {
                        s.setAttribute('stroke', '#ff8c00');
                        s.setAttribute('fill', '#ff8c00');
                    } else {
                        s.setAttribute('stroke', '#ccc');
                        s.setAttribute('fill', 'none');
                    }
                });
            });
            star.addEventListener('mouseout', () => {
                const currentRating = parseInt(ratingInput?.value) || 0;
                stars.forEach((s, i) => {
                    if (i < currentRating) {
                        s.setAttribute('fill', '#ff8c00');
                        s.setAttribute('stroke', '#ff8c00');
                    } else {
                        s.setAttribute('fill', 'none');
                        s.setAttribute('stroke', '#ccc');
                    }
                });
            });
        });
    }
    
    setupStarListeners();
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

// --- Socket.IO for Real-Time Updates ---
let currentVisitorId = null;

function initSocketIO() {
    if (typeof io !== 'undefined') {
        const socket = io();
    residentSocket = socket;
    socket.on('gate_status_changed', () => window.dispatchEvent(new Event('urvoic:notifications')));
    socket.on('new_message', data => {
        if (currentChatGroupId && (!data.group_id || data.group_id === currentChatGroupId)) loadChatMessages(currentChatGroupId);
    });
        
        socket.on('connect', function() {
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
            addResidentNotification('Visitor at Gate', `${data.visitor_name} is requesting entry to your flat`);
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
            loadResidentVisitors(); // Refresh list
        } else {
            showToast('Error updating status', 'error');
        }
    });
}

// --- SIDEBAR & NOTIFICATION SCRIPT ---
document.addEventListener('DOMContentLoaded', function() {
    initLogout();

    initResidentNotifications();
    initChatInput();
    initRatingStars();
    loadMyProfileData();
    initBackButtonHandling();
    initHomeLinkNav();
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
    document.getElementById('heroSearchInput')?.addEventListener('keydown', event => {
        if (event.key === 'Enter') handleSearch();
    });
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

function loadResidentDashboard() {
    fetch('/api/activity-logs')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.activities) {
                const list = document.querySelector('.activity-list');
                if (list && data.activities.length > 0) {
                    list.innerHTML = data.activities.slice(0, 5).map(act => `
                        <li>
                            <i data-lucide="activity" class="activity-icon-sm" style="color: var(--brand);"></i>
                            <span class="activity-text">${escapeHtml(act.description)}</span>
                            <span class="activity-timestamp">${new Date(act.created_at || act.timestamp).toLocaleTimeString()}</span>
                        </li>
                    `).join('');
                    window.lucide?.createIcons();
                }
            }
        })
        .catch(err => console.log('Activity loaded with defaults'));

    fetch('/api/maintenance-requests')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const countEl = document.getElementById('maintenance-count');
                if (countEl) countEl.textContent = data.requests ? data.requests.length : 0;
            }
        })
        .catch(err => console.log('Maintenance loaded with defaults'));
}

window.addEventListener('load', loadResidentDashboard);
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
