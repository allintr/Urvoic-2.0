// Business Dashboard JavaScript
let navigationHistory = ['dashboard-view'];
let currentView = 'dashboard-view';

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
            showPage('dashboard');
        });
    }
}

function initBackButtonHandling() {
    window.history.pushState({ view: 'dashboard-view' }, '', window.location.pathname);
    
    window.addEventListener('popstate', (event) => {
        if (event.state && event.state.view) {
            if (event.state.view === 'dashboard-view' && currentView === 'dashboard-view') {
                showLogoutConfirmation();
                window.history.pushState({ view: 'dashboard-view' }, '', window.location.pathname);
            } else {
                navigateToViewBusiness(event.state.view, false);
                loadPageData(event.state.view.replace(/-view$/, ''));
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

function navigateToViewBusiness(viewId, addToHistory = true) {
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

// --- Master "On Load" ---
document.addEventListener('DOMContentLoaded', () => {
    window.lucide?.createIcons();
    initViewSwitcher();
    initSidebar();
    
    initRating();
    initProfileEdit();
    initBookingTabs();
    initScheduleModal();
    initRatingFilters();
    initCalendarToggles();
    initBusinessReviewReplies();

    initLogout();

    initBackButtonHandling();
    initHomeLinkNav();
    loadBusinessDashboard();
    loadBusinessBookings();
    loadMyProfileData();
});

function loadBusinessDashboard() {
    fetch('/api/business/stats')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const totalBookingsEl = document.getElementById('business-total-bookings');
                const avgRatingEl = document.getElementById('business-avg-rating');
                const pendingReqEl = document.getElementById('business-pending-requests');
                const earningsEl = document.getElementById('business-earnings');
                
                if (totalBookingsEl) totalBookingsEl.textContent = data.total_bookings || 0;
                if (avgRatingEl) avgRatingEl.textContent = (data.avg_rating || 0).toFixed(1);
                if (pendingReqEl) pendingReqEl.textContent = data.pending_requests || 0;
                if (earningsEl) earningsEl.textContent = '₹' + (data.earnings || 0);
            }
        })
        .catch(err => console.log('Stats loaded with defaults'));
    
    fetch('/api/business/bookings')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                updateBookingsList(data.bookings || []);
            }
        })
        .catch(err => console.log('Bookings loaded with defaults'));
    
    fetch('/api/activity-logs?user_only=true')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.activities) {
                const list = document.querySelector('.activity-list');
                if (list && data.activities.length > 0) {
                    list.innerHTML = data.activities.slice(0, 5).map(act => {
                        return `<li><i data-lucide="activity" class="activity-icon-sm" style="color: var(--brand);"></i><span class="activity-text">${escapeHtml(act.description)}</span></li>`;
                    }).join('');
                    window.lucide?.createIcons();
                } else if (list) {
                    list.innerHTML = '<li style="text-align:center;color:#999;">No recent activity</li>';
                }
            }
        })
        .catch(err => console.log('Activity loaded with defaults'));
}

function updateBookingsList(bookings) {
    const newRequests = bookings.filter(b => b.status === 'pending');
    const upcoming = bookings.filter(b => b.status === 'in_progress');
    
    const newCount = document.getElementById('new-requests-count');
    if (newCount) newCount.textContent = newRequests.length;
    
    const upcomingCount = document.getElementById('upcoming-count');
    if (upcomingCount) upcomingCount.textContent = upcoming.length;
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

// --- Toast Notification (Global) ---
function showToast(message, type) {
    window.urvoicToast(message, type);
}


// --- View-Switching Logic ---
const allViews = document.querySelectorAll('.view-section');
function hideAllViews() {
    allViews.forEach(view => view.classList.remove('active-view'));
}

// UPDATED: showPage function now accepts an optional tabId
function showPage(pageId, infoKey = null, tabId = null) {
    hideAllViews();
    const view = document.getElementById(pageId + '-view');
    if (view) {
        view.classList.add('active-view');
        window.scrollTo(0,0);
        
        navigateToViewBusiness(pageId + '-view');
        loadPageData(pageId);
        
        // Handle info page content (for footer links)
        if (pageId === 'info' && infoKey) {
            const data = pageData[infoKey];
            if (data) {
                document.getElementById('info-page-title').innerText = data.title;
                document.getElementById('info-page-subtitle').innerText = data.subtitle;
                document.getElementById('info-page-content').innerHTML = data.content;
            }
        }
        
        // NEW: Handle auto-switching to a specific tab
        if (tabId) {
            const tabButton = view.querySelector(`.toggle-btn[data-tab="${tabId}"]`);
            const tabContent = document.getElementById(tabId);
            
            if (tabButton && tabContent) {
                // Deactivate all tabs in that group
                const tabGroup = tabButton.closest('.form-toggle');
                tabGroup.querySelectorAll('.toggle-btn').forEach(btn => btn.classList.remove('active'));
                
                // Deactivate all tab content
                const contentGroup = tabContent.parentElement;
                contentGroup.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
                
                // Activate the target tab and content
                tabButton.classList.add('active');
                tabContent.classList.add('active');
            }
        }
        
    } else {
        console.error('View not found: ' + pageId + '-view');
        document.getElementById('dashboard-view').classList.add('active-view');
    }
}

function loadPageData(pageId) {
    switch(pageId) {
        case 'dashboard':
            loadBusinessDashboard();
            break;
        case 'platform-billing':
            loadBusinessPlatformBills();
            break;
        case 'bookings':
            loadBusinessBookings();
            break;
        case 'schedule':
            loadBusinessSchedule();
            break;
        case 'reviews':
            loadBusinessReviews();
            break;
        case 'profile':
            loadMyProfileData();
            loadBusinessReviews();
            break;
    }
}

function loadBusinessDashboardData() {
    fetch('/api/business/bookings')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                const pending = data.bookings.filter(b => b.status === 'pending').length;
                const inProgress = data.bookings.filter(b => b.status === 'in_progress').length;
                updateDashboardStats(pending, inProgress);
            }
        })
        .catch(err => console.log('Error loading dashboard data'));
    
    loadBusinessActivityLogs();
}

function updateDashboardStats(pending, inProgress) {
    const pendingEl = document.getElementById('pending-requests-count');
    const progressEl = document.getElementById('in-progress-count');
    if (pendingEl) pendingEl.textContent = pending;
    if (progressEl) progressEl.textContent = inProgress;
}

function loadBusinessActivityLogs() {
    fetch('/api/activity-logs?limit=5')
        .then(res => res.json())
        .then(data => {
            if (data.success && data.activities) {
                const container = document.querySelector('.activity-list');
                if (container && data.activities.length > 0) {
                    container.innerHTML = data.activities.map(act => {
                        const timeAgo = getTimeAgo(new Date(act.created_at));
                        return `<li class="activity-item"><span class="activity-action">${escapeHtml(act.action)}</span> ${escapeHtml(act.description)} <span class="activity-time">${escapeHtml(timeAgo)}</span></li>`;
                    }).join('');
                } else if (container) {
                    container.innerHTML = '<li style="text-align:center;color:#999;padding:20px;">No recent activity</li>';
                }
            }
        })
        .catch(err => console.log('Error loading activity logs'));
}

function loadBusinessBookings() {
    fetch('/api/business/bookings')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                renderScheduleBookings = data.bookings || [];
                displayBusinessBookings(renderScheduleBookings);
            }
        })
        .catch(err => console.log('Error loading bookings'));
}

function displayBusinessBookings(bookings) {
    const newRequestsContainer = document.getElementById('booking-new-requests');
    const upcomingContainer = document.getElementById('booking-upcoming-list');
    const historyContainer = document.getElementById('booking-history-list');
    const todayScheduleList = document.getElementById('today-schedule-list');
    
    const pending = bookings.filter(b => b.status === 'pending' || b.status === 'assigned');
    const upcoming = bookings.filter(b => b.status === 'in_progress' || b.status === 'approved');
    const history = bookings.filter(b => b.status === 'completed' || b.status === 'denied');
    
    const newTabBtn = document.querySelector('.toggle-btn[data-tab="tab-new"]');
    const upcomingTabBtn = document.querySelector('.toggle-btn[data-tab="tab-upcoming"]');
    const historyTabBtn = document.querySelector('.toggle-btn[data-tab="tab-history"]');
    
    if (newTabBtn) {
        newTabBtn.innerHTML = `<i data-lucide="bell-ring" style="width: 16px;"></i> New Requests (${pending.length})`;
    }
    if (upcomingTabBtn) {
        upcomingTabBtn.innerHTML = `<i data-lucide="calendar" style="width: 16px;"></i> Upcoming (${upcoming.length})`;
    }
    if (historyTabBtn) {
        historyTabBtn.innerHTML = `<i data-lucide="history" style="width: 16px;"></i> History (${history.length})`;
    }
    window.lucide?.createIcons();
    
    if (newRequestsContainer) {
        if (pending.length === 0) {
            newRequestsContainer.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No pending requests</p>';
        } else {
            newRequestsContainer.innerHTML = pending.map(b => {
                const createdDate = b.created_at ? new Date(b.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
                return `
                <div class="member-list-item booking-item" data-id="${Number(b.id)}">
                    <div class="profile-pic-placeholder-sm" style="background-color: var(--yellow-bg-light);"><i data-lucide="bell-ring"></i></div>
                    <div class="member-info">
                        <div class="member-name">${escapeHtml(b.title)}</div>
                        <div class="member-detail">Flat ${escapeHtml(b.flat_number || 'N/A')} • ${escapeHtml(b.society_name || '')}</div>
                        <div class="member-detail" style="font-size:11px;color:#888;">${escapeHtml(b.description || '')}</div>
                    </div>
                    <div class="booking-actions-inline">
                        <button class="btn-sm btn-accept" data-title="${escapeHtml(b.title)}" onclick="openScheduleModal(${Number(b.id)}, this.dataset.title)">Schedule</button>
                        <button class="btn-sm btn-decline" onclick="declineBooking(${Number(b.id)}, this)">Decline</button>
                    </div>
                </div>
            `}).join('');
            window.lucide?.createIcons();
        }
    }
    
    if (upcomingContainer) {
        if (upcoming.length === 0) {
            upcomingContainer.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No upcoming bookings</p>';
        } else {
            upcomingContainer.innerHTML = upcoming.map(b => {
                const scheduleDate = b.scheduled_date || 'TBD';
                const scheduleTime = b.scheduled_time || '';
                return `
                <div class="member-list-item booking-item" data-id="${Number(b.id)}">
                    <div class="profile-pic-placeholder-sm" style="background-color: var(--blue-bg);"><i data-lucide="calendar-check"></i></div>
                    <div class="member-info">
                        <div class="member-name">${escapeHtml(b.title)}</div>
                        <div class="member-detail">Flat ${escapeHtml(b.flat_number || 'N/A')} • ${escapeHtml(scheduleDate)} ${escapeHtml(scheduleTime)}</div>
                    </div>
                    <div class="booking-actions-inline">
                        <button class="btn-sm btn-complete" onclick="completeBooking(${Number(b.id)}, this)">Complete</button>
                    </div>
                </div>
            `}).join('');
            window.lucide?.createIcons();
        }
    }
    
    if (historyContainer) {
        if (history.length === 0) {
            historyContainer.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No booking history</p>';
        } else {
            historyContainer.innerHTML = history.map(b => {
                const statusClass = b.status === 'completed' ? 'status-completed' : 'status-denied';
                const statusText = b.status === 'completed' ? 'Completed' : 'Declined';
                const billBtn = '';
                return `
                <div class="member-list-item booking-item" data-id="${Number(b.id)}">
                    <div class="profile-pic-placeholder-sm" style="background-color: ${b.status === 'completed' ? 'var(--green-bg)' : 'var(--red-bg)'};"><i data-lucide="${b.status === 'completed' ? 'check-circle' : 'x-circle'}"></i></div>
                    <div class="member-info">
                        <div class="member-name">${escapeHtml(b.title)}</div>
                        <div class="member-detail">Flat ${escapeHtml(b.flat_number || 'N/A')} • ${escapeHtml(b.resident_name || 'Resident')}</div>
                    </div>
                    <div class="booking-actions-inline">
                        ${billBtn}
                        <span class="status-badge ${statusClass}">${statusText}</span>
                    </div>
                </div>
            `}).join('');
            window.lucide?.createIcons();
        }
    }
    
    if (todayScheduleList) {
        const today = todayInIndia().toISOString().slice(0, 10);
        const todayBookings = upcoming.filter(b => b.scheduled_date === today);
        
        if (todayBookings.length === 0) {
            todayScheduleList.innerHTML = '<li style="color:#999;text-align:center;padding:20px;">No bookings scheduled for today</li>';
        } else {
            todayScheduleList.innerHTML = todayBookings.map(b => `
                <li class="schedule-item">
                    <span class="schedule-time">${escapeHtml(b.scheduled_time || 'TBD')}</span>
                    <div class="schedule-info">
                        <span class="schedule-title">${escapeHtml(b.title)}</span>
                        <span class="schedule-location">Flat ${escapeHtml(b.flat_number || 'N/A')}</span>
                    </div>
                </li>
            `).join('');
        }
    }
}

let currentSchedulingBookingId = null;

function openScheduleModal(bookingId, bookingTitle) {
    currentSchedulingBookingId = bookingId;
    const modal = document.getElementById('schedule-modal');
    const dateInput = document.getElementById('booking-date');
    const timeInput = document.getElementById('booking-time');
    const modalTitle = modal.querySelector('.modal-title');
    
    if (modalTitle) {
        modalTitle.textContent = `Schedule: ${bookingTitle}`;
    }
    
    const today = todayInIndia().toISOString().slice(0, 10);
    if (dateInput) { dateInput.value = today; dateInput.min = today; }
    if (timeInput) timeInput.value = '10:00';
    
    if (modal) {
        modal.classList.add('active');
    }
}

function closeScheduleModal() {
    const modal = document.getElementById('schedule-modal');
    if (modal) {
        modal.classList.remove('active');
    }
    currentSchedulingBookingId = null;
}

function confirmScheduleBooking() {
    if (!currentSchedulingBookingId) {
        showToast('No booking selected', 'error');
        return;
    }
    
    const dateInput = document.getElementById('booking-date');
    const timeInput = document.getElementById('booking-time');
    
    const scheduledDate = dateInput ? dateInput.value : '';
    const scheduledTime = timeInput ? timeInput.value : '';
    
    if (!scheduledDate || !scheduledTime || scheduledDate < todayInIndia().toISOString().slice(0, 10)) {
        showToast('Choose a current or future date and a time.', 'error');
        return;
    }
    
    const confirmBtn = document.getElementById('confirm-schedule-btn');
    if (confirmBtn.disabled) return;
    confirmBtn.disabled = true;
    fetch(`/api/maintenance-requests/${currentSchedulingBookingId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            scheduled_date: scheduledDate,
            scheduled_time: scheduledTime
        })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            showToast('Booking accepted and scheduled!', 'success');
            closeScheduleModal();
            loadBusinessBookings();
            loadBusinessDashboard();
        } else {
            showToast(data.message || 'Failed to accept', 'error');
        }
    })
    .catch(() => showToast('Could not accept this booking.', 'error'))
    .finally(() => { confirmBtn.disabled = false; });
}

function initScheduleModal() {
    const modal = document.getElementById('schedule-modal');
    if (!modal) return;
    
    const closeButtons = modal.querySelectorAll('.modal-close-btn');
    closeButtons.forEach(btn => {
        btn.addEventListener('click', closeScheduleModal);
    });
    
    const confirmBtn = document.getElementById('confirm-schedule-btn');
    if (confirmBtn) {
        confirmBtn.addEventListener('click', confirmScheduleBooking);
    }
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeScheduleModal();
        }
    });
}

function acceptBooking(bookingId) {
    openScheduleModal(bookingId, 'Booking');
}

const pendingBookingDeclines = new Set();

async function declineBooking(bookingId, button) {
    if (button?.disabled || pendingBookingDeclines.has(bookingId)) return;
    pendingBookingDeclines.add(bookingId);
    try {
        const confirmed = await window.urvoicDialog.confirm({
            title: 'Decline this booking?',
            message: 'The request will be returned to the requester for reassignment.',
            confirmLabel: 'Decline booking',
            cancelLabel: 'Keep booking',
            destructive: true,
        });
        if (confirmed) await updateBookingDecision(bookingId, 'deny', button);
    } catch {
        showToast('Could not decline this booking. Try again.', 'error');
    } finally {
        pendingBookingDeclines.delete(bookingId);
    }
}

function completeBooking(bookingId, button) {
    return updateBookingDecision(bookingId, 'complete', button);
}
async function updateBookingDecision(bookingId, action, button) {
    if (button?.disabled) return;
    if (button) button.disabled = true;
    try {
        const response = await fetch(`/api/maintenance-requests/${bookingId}/${action}`, {method:'POST'});
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        showToast(action === 'complete' ? 'Booking completed.' : 'Booking declined.', 'success');
        loadBusinessBookings();
        loadBusinessDashboard();
    } catch (error) {
        showToast(error.message || 'Could not update the booking.', 'error');
    } finally {
        if (button) button.disabled = false;
    }
}


function loadBusinessReviews() {
    fetch('/api/reviews')
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                displayBusinessReviews(data.reviews || []);
            }
        })
        .catch(err => console.log('Error loading reviews'));
}

function displayBusinessReviews(reviews) {
    const container = document.getElementById('business-reviews-list') || document.getElementById('review-list-container');
    if (!container) return;
    

    
    container.innerHTML = reviews.map(r => {
        const rating = Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0)));
        const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
        const date = r.created_at ? new Date(r.created_at) : new Date();
        const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        const reviewText = r.review_text || r.comment || 'No comment';
        const replyText = r.business_comment || r.reply;
        
        return `
            <div class="review-card" data-review-id="${Number(r.id)}" data-rating="${rating}">
                <div class="review-header">
                    <span class="reviewer-name">${escapeHtml(r.reviewer_name || 'Resident')}</span>
                    <span class="review-rating">${stars}</span>
                </div>
                <p class="review-text">${escapeHtml(reviewText)}</p>
                ${r.photo_url ? `<img src="${escapeHtml(r.photo_url)}" alt="Review photo" class="content-photo" loading="lazy">` : ''}
                <span class="review-date">${escapeHtml(dateStr)}</span>
                ${!replyText ? `
                    <div class="review-actions">
                        <button type="button" class="btn-reply">Reply</button>
                        <form class="review-reply-form" hidden>
                            <textarea name="reply" aria-label="Reply to review" maxlength="2000" required></textarea>
                            <button type="submit" class="btn-primary">Post reply</button>
                            <button type="button" class="btn-comment-cancel">Cancel</button>
                        </form>
                    </div>
                ` : `
                    <div class="review-reply">
                        <span class="reply-label">Your reply:</span>
                        <p>${escapeHtml(replyText)}</p>
                    </div>
                `}
            </div>
        `;
    }).join('');
    const counts = [0,0,0,0,0,0];
    for (const review of reviews) if (Number.isInteger(Number(review.rating)) && review.rating >= 1 && review.rating <= 5) counts[Number(review.rating)]++;
    document.querySelectorAll('#reviews-view [data-rating-filter]').forEach(button => {
        const count = counts[Number(button.dataset.ratingFilter)];
        button.querySelector('.filter-count').textContent = count;
        button.querySelector('progress').value = reviews.length ? 100 * count / reviews.length : 0;
    });
    document.getElementById('business-total-reviews').textContent = `Based on ${reviews.length} review${reviews.length === 1 ? '' : 's'}`;
    const average = reviews.length ? reviews.reduce((sum,review) => sum + Number(review.rating),0) / reviews.length : 0;
    document.getElementById('business-overall-rating').textContent = average.toFixed(1);
    document.querySelectorAll('#business-rating-stars > *').forEach((star,index) => star.classList.toggle('is-filled', index < Math.round(average)));
    document.getElementById('profile-reviews-list').innerHTML = reviews.slice(0,3).map(review =>
        `<article class="ops-record"><div><strong>${escapeHtml(review.reviewer_name || 'Resident')}</strong><p>${escapeHtml(review.review_text)}</p></div><span class="ops-tag">${Number(review.rating)}/5</span></article>`
    ).join('') || '<p class="ops-empty">No customer reviews yet.</p>';
    applyBusinessReviewFilter();
}




function initBusinessReviewReplies() {
    const region = document.getElementById('business-reviews-list') || document.getElementById('review-list-container');
    if (!region) return;
    region.addEventListener('click', event => {
        const button = event.target.closest('.btn-reply, .btn-comment-cancel');
        if (!button) return;
        const form = button.closest('.review-card').querySelector('.review-reply-form');
        form.hidden = !button.classList.contains('btn-reply');
        if (!form.hidden) form.querySelector('textarea').focus();
    });
    region.addEventListener('submit', async event => {
        const form = event.target.closest('.review-reply-form');
        if (!form) return;
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        button.disabled = true;
        try {
            const review = form.closest('[data-review-id]').dataset.reviewId;
            const comment = new FormData(form).get('reply').trim();
            if (!comment) throw new Error('Enter a reply.');
            const response = await fetch('/api/reviews/' + review + '/comment', {
                method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({comment})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message);
            showToast('Reply posted.', 'success');
            loadBusinessReviews();
        } catch (error) {
            showToast(error.message || 'Could not post your reply.', 'error');
        } finally {
            button.disabled = false;
        }
    });
}

// UPDATED: initViewSwitcher now checks for data-tab
function initViewSwitcher() {
    document.body.addEventListener('click', (e) => {
        const button = e.target.closest('[data-page]');
        if (button) {
            e.preventDefault();
            const pageId = button.dataset.page;
            const infoKey = button.dataset.info || null;
            const tabId = button.dataset.tab || null; // NEW: Check for tab
            
            showPage(pageId, infoKey, tabId); // NEW: Pass tabId to showPage
        }
    });
    
    document.getElementById('business-tool-search')?.addEventListener('submit', event => {
        event.preventDefault();
        const query = document.getElementById('heroSearchInput').value.toLowerCase().trim();
        if (/review|rating|feedback/.test(query)) showPage('reviews');
        else if (/schedule|calendar|appointment/.test(query)) showPage('schedule');
        else if (/bill|payment|charges|dues|receipt/.test(query)) showPage('platform-billing');
        else if (/booking|request|job/.test(query)) showPage('bookings');
        else if (/profile|business|account/.test(query)) showPage('profile');
        else showToast('No workspace tool matched that search.', 'info');
    });
    const headerSearch = document.getElementById('header-search-btn');
    if(headerSearch) {
        headerSearch.addEventListener('click', () => {
            showPage('dashboard');
            setTimeout(() => {
                document.getElementById('heroSearchInput').focus();
            }, 100);
        });
    }
}

// --- NEW: Sidebar & Notification Logic (from Guard) ---
function initSidebar() {
    const hamburgerBtn = document.getElementById('hamburger-btn');
    const sidebar = document.getElementById('sidebar-nav');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    const notificationBtn = document.getElementById('header-notify-btn');
    const notificationPanel = document.getElementById('notificationPanel');
    const notificationOverlay = document.getElementById('notificationOverlay');
    const closeNotifyBtn = document.getElementById('close-notifications-btn');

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
    
    if (notificationBtn) {
        notificationBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = notificationPanel.classList.contains('active');
            closeAllPanels();
            if (!isOpen) {
                notificationPanel.classList.add('active');
                notificationOverlay.classList.add('active');
            }
        });
    }

    if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeAllPanels); 
    if (notificationOverlay) notificationOverlay.addEventListener('click', closeAllPanels);
    if (closeNotifyBtn) closeNotifyBtn.addEventListener('click', closeAllPanels);
    
    if (sidebar) {
        sidebar.querySelectorAll('.btn-sidebar').forEach(btn => {
            btn.addEventListener('click', closeAllPanels);
        });
    }
    if (notificationPanel) {
        notificationPanel.querySelectorAll('.notification-item').forEach(item => {
            item.addEventListener('click', closeAllPanels);
        });
    }
}

// --- Rating Logic (for Dashboard) ---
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
                
                const businessNameEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Business Name"] .profile-detail-value');
                if (businessNameEl) businessNameEl.textContent = user.business_name || 'N/A';
                
                const ownerNameEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Owner Name"] .profile-detail-value');
                if (ownerNameEl) ownerNameEl.textContent = user.full_name || 'N/A';
                
                const emailEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Email"] .profile-detail-value');
                if (emailEl) emailEl.textContent = user.email || 'N/A';
                
                const phoneEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Phone No."] .profile-detail-value');
                if (phoneEl) phoneEl.textContent = user.phone || 'N/A';
                
                const timing = document.querySelector('#profile-view [data-field-name="Service Timings"] .profile-detail-value');
                if (timing) timing.textContent = user.service_hours || 'Not set';
                const unit = document.querySelector('#profile-view [data-field-name="Office / Unit No."] .profile-detail-value');
                if (unit) unit.textContent = user.business_address || 'Not set';
                const categoryEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Service Category"] .profile-detail-value');
                if (categoryEl) categoryEl.textContent = user.business_category || 'N/A';
                
                const addressEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Address"] .profile-detail-value');
                if (addressEl) addressEl.textContent = user.business_address || 'N/A';
                
                const descEl = document.querySelector('#profile-view .profile-detail-item[data-field-name="Description"] .profile-detail-value');
                if (descEl) descEl.textContent = user.business_description || 'N/A';
                
                const sidebarName = document.querySelector('.sidebar-profile .profile-name');
                if (sidebarName) sidebarName.textContent = user.business_name || 'Business';
                
                const sidebarFlat = document.querySelector('.sidebar-profile .profile-flat');
                if (sidebarFlat) sidebarFlat.textContent = user.business_category || 'Service Provider';
                
                const sidebarInitial = document.querySelector('.sidebar-profile .profile-pic-placeholder');
                if (sidebarInitial && user.business_name) {
                    sidebarInitial.textContent = user.business_name.charAt(0).toUpperCase();
                }
                
                const placeholder = document.getElementById('business-pic-placeholder');
                const profilePic = document.getElementById('business-profile-pic');
                if (user.profile_photo && profilePic && placeholder) {
                    profilePic.src = user.profile_photo;
                    profilePic.style.display = 'block';
                    placeholder.style.display = 'none';
                } else if (placeholder && user.business_name) {
                    placeholder.textContent = user.business_name.charAt(0).toUpperCase();
                }
            }
        })
        .catch(err => console.log('Error loading profile data'));
}

// --- Profile Page Logic ---
let businessActivityLog = [];
let businessNotifications = [];


function initProfileEdit() {
    window.installUrvoicProfileEdit();
}

// --- Bookings Page Logic ---
let itemToSchedule = null;
const scheduleModal = document.getElementById('schedule-modal');

function initBookingTabs() {
    const tabContainer = document.querySelector('#bookings-view .form-toggle');
    if (!tabContainer) return;
    
    const tabButtons = tabContainer.querySelectorAll('.toggle-btn');
    const tabContents = document.querySelectorAll('#bookings-view .tab-content');

    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const targetId = button.dataset.tab;
            const targetContent = document.getElementById(targetId);
            tabButtons.forEach(btn => btn.classList.remove('active'));
            button.classList.add('active');
            tabContents.forEach(content => content.classList.remove('active'));
            if (targetContent) targetContent.classList.add('active');
        });
    });
}


// NEW: Booking Schedule Modal Logic


// --- Reviews Page Logic ---
function initRatingFilters() {
    const root = document.getElementById('reviews-view');
    root.addEventListener('click', event => {
        const button = event.target.closest('[data-rating-filter], .btn-filter-all');
        if (!button) return;
        root.dataset.activeRating = button.dataset.ratingFilter || 'all';
        applyBusinessReviewFilter();
    });
}
function applyBusinessReviewFilter() {
    const root = document.getElementById('reviews-view');
    const rating = root.dataset.activeRating || 'all';
    const cards = [...root.querySelectorAll('#review-list-container .review-card[data-rating]')];
    let shown = 0;
    cards.forEach(card => {
        card.hidden = rating !== 'all' && card.dataset.rating !== rating;
        if (!card.hidden) shown++;
    });
    root.querySelectorAll('[data-rating-filter], .btn-filter-all').forEach(button => {
        const active = (button.dataset.ratingFilter || 'all') === rating;
        button.classList.toggle('active',active);
        button.setAttribute('aria-pressed',String(active));
    });
    root.querySelector('#review-list-title').textContent = rating === 'all' ? `All reviews (${shown})` : `${rating}-star reviews (${shown})`;
    const empty = root.querySelector('#no-reviews-found');
    empty.hidden = shown > 0;
    empty.textContent = rating === 'all' ? 'No customer reviews yet.' : 'No reviews match this rating.';
}
const scheduleDate = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
});
let scheduleMode = 'week';
let scheduleAnchor;
let renderScheduleBookings = [];

function todayInIndia() {
    const pieces = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Kolkata'
    }).formatToParts(new Date());
    const value = type => Number(pieces.find(part => part.type === type).value);
    return new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
}

function scheduleRange() {
    const start = new Date(scheduleAnchor);
    const end = new Date(scheduleAnchor);
    if (scheduleMode === 'month') {
        start.setUTCDate(1);
        end.setUTCDate(1);
        end.setUTCMonth(end.getUTCMonth() + 1);
    } else {
        start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
        end.setTime(start.getTime());
        end.setUTCDate(end.getUTCDate() + 7);
    }
    return {start, end};
}

function renderBusinessSchedule() {
    const list = document.getElementById('calendar-bookings');
    const label = document.getElementById('calendar-period');
    if (!list || !label) return;
    const {start, end} = scheduleRange();
    const last = new Date(end);
    last.setUTCDate(last.getUTCDate() - 1);
    label.textContent = scheduleMode === 'month'
        ? new Intl.DateTimeFormat('en-IN', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(start)
        : scheduleDate.format(start) + ' – ' + scheduleDate.format(last);
    const firstKey = start.toISOString().slice(0, 10);
    const endKey = end.toISOString().slice(0, 10);
    const bookings = renderScheduleBookings.filter(item => item.scheduled_date &&
        item.scheduled_date >= firstKey && item.scheduled_date < endKey && item.status !== 'denied'
    ).sort((a, b) => (a.scheduled_date + (a.scheduled_time || '')).localeCompare(b.scheduled_date + (b.scheduled_time || '')));
    const items = bookings.map(item => {
        const entry = document.createElement('li');
        const heading = document.createElement('strong');
        const detail = document.createElement('p');
        heading.textContent = item.title;
        detail.textContent = [scheduleDate.format(new Date(item.scheduled_date + 'T00:00:00Z')),
            item.scheduled_time ? item.scheduled_time + ' IST' : '', item.society_name, item.flat_number].filter(Boolean).join(' · ');
        entry.append(heading, detail);
        return entry;
    });
    list.replaceChildren(...items);
    if (!items.length) list.textContent = 'No bookings scheduled for this period.';
}

async function loadBusinessSchedule() {
    const list = document.getElementById('calendar-bookings');
    try {
        const response = await fetch('/api/business/bookings');
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message);
        renderScheduleBookings = result.bookings || [];
        renderBusinessSchedule();
    } catch {
        list.textContent = 'Could not load bookings. Reopen your schedule to try again.';
    }
}

function initCalendarToggles() {
    const toolbar = document.querySelector('#schedule-view .calendar-toolbar');
    if (!toolbar) return;
    scheduleAnchor = todayInIndia();
    const modes = toolbar.querySelectorAll('[data-view]');
    modes.forEach(button => button.addEventListener('click', () => {
        scheduleMode = button.dataset.view;
        modes.forEach(mode => {
            const active = mode === button;
            mode.classList.toggle('active', active);
            mode.setAttribute('aria-pressed', String(active));
        });
        renderBusinessSchedule();
    }));
    toolbar.querySelectorAll('[data-calendar-step]').forEach(button => button.addEventListener('click', () => {
        const step = Number(button.dataset.calendarStep);
        if (!step) scheduleAnchor = todayInIndia();
        else if (scheduleMode === 'month') {
            scheduleAnchor.setUTCDate(1);
            scheduleAnchor.setUTCMonth(scheduleAnchor.getUTCMonth() + step);
        } else scheduleAnchor.setUTCDate(scheduleAnchor.getUTCDate() + 7 * step);
        renderBusinessSchedule();
    }));
}

// --- NEW: Info Page (for footer) ---
const pageData = {
    about: { title: "About Us", subtitle: "Building better communities together", content: `<p>Urvoic is dedicated to connecting neighbors...</p>` },
    contact: { title: "Contact Us", subtitle: "We'd love to hear from you", content: `<p>Have questions or need support? Reach out to us!</p><strong>Email:</strong> support@urvoic.com<br><strong>Phone:</strong> +91 123 456 7890` },
    help: { title: "Help Center", subtitle: "Frequently Asked Questions", content: `<p>How do I manage bookings? ...</p>` },
    privacy: { title: "Privacy Policy", subtitle: "Last updated: Nov 2025", content: `<p>Your privacy is important to us...</p>` },
    terms: { title: "Terms & Conditions", subtitle: "Rules for using Urvoic", content: `<p>By accessing Urvoic, you agree...</p>` },
    guidelines: { title: "Community Guidelines", subtitle: "Keeping our community safe", content: `<p>To ensure a positive experience...</p>` }
};

function navigateToInfo(pageKey) {
    hideAllViews();
    const data = pageData[pageKey];
    if (data) {
        document.getElementById('info-page-title').innerText = data.title;
        document.getElementById('info-page-subtitle').innerText = data.subtitle;
        document.getElementById('info-page-content').innerHTML = data.content;
        const infoView = document.getElementById('info-view');
        if (infoView) infoView.classList.add('active-view');
        window.lucide?.createIcons();
        window.scrollTo(0, 0);
    }
}



function showBusinessPlatformBills() {
    showPage('platform-billing');
}

let businessCheckoutLoader;
function prepareBusinessCheckout() {
    if (window.Razorpay) return Promise.resolve();
    if (!businessCheckoutLoader) {
        businessCheckoutLoader = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.addEventListener('load', () => window.Razorpay ? resolve() : reject(new Error('Online checkout could not load.')), {once: true});
            script.addEventListener('error', () => reject(new Error('Online checkout could not load.')), {once: true});
            document.head.append(script);
        }).catch(error => {
            businessCheckoutLoader = null;
            throw error;
        });
    }
    return businessCheckoutLoader;
}

let businessBillingRequest = 0;
async function loadBusinessPlatformBills() {
    const due = document.getElementById('business-platform-pending');
    const paid = document.getElementById('business-platform-paid');
    const sequence = ++businessBillingRequest;
    const formatAmount = new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'});
    const methodLabels = {bank_transfer:'Bank transfer', upi:'UPI', cash:'Cash', razorpay:'Razorpay'};
    const formatDue = new Intl.DateTimeFormat('en-IN', {dateStyle:'medium', timeZone:'UTC'});
    const empty = (list, message) => {
        const placeholder = document.createElement('li');
        placeholder.className = 'business-bill-empty';
        placeholder.textContent = message;
        list.replaceChildren(placeholder);
    };
    const billRow = bill => {
        const item = document.createElement('li');
        item.className = 'business-bill';
        const line = document.createElement('header');
        const title = document.createElement('strong');
        title.textContent = bill.description || 'Urvoic platform bill';
        const amount = document.createElement('span');
        amount.textContent = formatAmount.format(bill.amount);
        line.append(title, amount);
        const details = document.createElement('p');
        const date = new Date(bill.due_date);
        details.textContent = bill.status === 'paid' ? [
            'Paid', bill.paid_date ? window.urvoicTimestamp(bill.paid_date) : '', methodLabels[bill.method]
        ].filter(Boolean).join(' · ') : Number.isNaN(date.getTime()) ? 'Pending' : 'Due ' + formatDue.format(date);
        item.append(line, details);
        if (bill.online_available) {
            const control = document.createElement('button');
            control.type = 'button';
            control.className = 'ops-primary';
            control.textContent = 'Pay online';
            control.setAttribute('aria-label','Pay online: ' + title.textContent);
            control.addEventListener('click', async () => {
                if (control.disabled) return;
                control.disabled = true;
                try {
                    await prepareBusinessCheckout();
                    await window.openUrvoicCheckout(bill.id, 'Urvoic business platform bill', loadBusinessPlatformBills);
                } catch (error) {
                    showToast(error.message || 'Online checkout is unavailable.', 'error');
                } finally {
                    control.disabled = false;
                }
            });
            item.append(control);
        } else if (bill.status === 'pending') {
            const note = document.createElement('p');
            note.textContent = 'Contact Urvoic for payment instructions.';
            item.append(note);
        }
        return item;
    };
    try {
        const response = await fetch('/api/platform-bills');
        const result = await response.json();
        if (sequence !== businessBillingRequest) return;
        if (!response.ok || !result.success) throw new Error(result.message);
        const bills = result.bills.filter(bill => bill.recipient_type === 'business');
        for (const [list, status, message] of [
            [due,'pending','No platform bills due.'], [paid,'paid','No recorded payments yet.']
        ]) {
            const entries = bills.filter(bill => bill.status === status);
            if (entries.length) list.replaceChildren(...entries.map(billRow));
            else empty(list, message);
        }
    } catch (error) {
        if (sequence !== businessBillingRequest) return;
        empty(due, error.message || 'Bills could not load. Reopen Platform bills to try again.');
        empty(paid, 'Payment history is unavailable.');
    }
}
