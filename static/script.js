// JavaScript file for Urvoic platform

// --- Data for Info Pages ---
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
                  <form onsubmit="handleContactFormSubmit(event)" style="display:flex; flex-direction:column; gap:15px; max-width:400px;">
                    <input type="text" class="form-input" name="name" placeholder="Your Name" required>
                    <input type="email" class="form-input" name="email" placeholder="Your Email" required>
                    <textarea class="form-input" rows="4" name="message" placeholder="How can we help?" required></textarea>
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

// --- View and Panel Elements ---
const landingView = document.getElementById('landing-view');
const loginView = document.getElementById('login-view');
const infoView = document.getElementById('info-view');
const appSidebar = document.getElementById('appSidebar');
const sidebarOverlay = document.getElementById('sidebarOverlay');
const notificationPanel = document.getElementById('notificationPanel');
const notificationOverlay = document.getElementById('notificationOverlay');

// --- Helper Functions ---
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type) {
    window.urvoicToast(message, type);
}

function closeAllPanels() {
  appSidebar?.classList.remove('active');
  if (appSidebar) appSidebar.inert = true;
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
  document.getElementById('menuBtn')?.setAttribute('aria-label', 'Open menu');
  sidebarOverlay?.classList.remove('active');
  notificationPanel?.classList.remove('active');
  notificationOverlay?.classList.remove('active');
}

// --- Navigation Logic ---
function hideAllViews() {
  landingView.classList.remove('active-view');
  loginView.classList.remove('active-view');
  infoView.classList.remove('active-view');
}

function navigateToLogin(mode, type) {
  closeAllPanels();
  hideAllViews();
  loginView.classList.add('active-view');
  setAuthMode(mode);
  if (type && mode !== 'register') { setUserType(type); }
  window.scrollTo(0, 0);
}

function navigateToHome() {
  closeAllPanels();
  hideAllViews();
  landingView.classList.add('active-view');
  window.scrollTo(0, 0);
}

function navigateToInfo(pageKey) {
  closeAllPanels();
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

function focusSearch() {
  if (!landingView.classList.contains('active-view')) { navigateToHome(); }
  const searchInput = document.getElementById('mainSearchInput');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { searchInput.focus(); }, 500);
}

// --- Dashboard Redirection ---
function redirectToDashboard(user) {
  if (user.user_type === 'business') {
    window.location.href = '/dashboard/business';
  } else if (user.role === 'admin') {
    window.location.href = '/dashboard/admin';
  } else if (user.role === 'guard') {
    window.location.href = '/dashboard/guard';
  } else {
    window.location.href = '/dashboard/resident';
  }
}

// --- Services Animation Logic ---
function showResidentsDetails() { animateServiceExpand('residentsDetails'); }
function hideResidentsDetails() { animateServiceCollapse('residentsDetails'); }
function showSocietyAdminDetails() { animateServiceExpand('societyAdminDetails'); }
function hideSocietyAdminDetails() { animateServiceCollapse('societyAdminDetails'); }
function showBusinessDetails() { animateServiceExpand('businessDetails'); }
function hideBusinessDetails() { animateServiceCollapse('businessDetails'); }

function animateServiceExpand(detailId) {
  const mainView = document.getElementById('servicesMain');
  const detailView = document.getElementById(detailId);
  const wrapper = document.getElementById('servicesWrapper');
  if (!mainView || !detailView || !wrapper) return; 

  wrapper.classList.add('expanded');
  mainView.style.opacity = '0';
  mainView.style.transform = 'translateX(-20px)';
  setTimeout(() => {
    mainView.style.display = 'none';
    detailView.style.display = 'flex';
    setTimeout(() => { detailView.classList.add('active'); }, 10);
  }, 300);
}
function animateServiceCollapse(detailId) {
  const mainView = document.getElementById('servicesMain');
  const detailView = document.getElementById(detailId);
  const wrapper = document.getElementById('servicesWrapper');
  if (!mainView || !detailView || !wrapper) return; 

  wrapper.classList.remove('expanded');
  detailView.classList.remove('active');
  setTimeout(() => {
    detailView.style.display = 'none';
    mainView.style.display = 'block';
    setTimeout(() => { mainView.style.opacity = '1'; mainView.style.transform = 'translateX(0)'; }, 10);
  }, 400);
}

// --- FINALIZED FORM HANDLERS (Direct API Calls) ---

async function handleLogin(event) {
  event.preventDefault(); // Prevents default form submission/page reload
  const form = event.target;
  const btn = form.querySelector('.form-submit-btn');
  const originalText = btn.innerText;
  
  btn.classList.add('loading');
  btn.innerText = 'Logging in...';
  btn.disabled = true;
  
  const passwordInput = form.querySelector('input[type="password"]');
  const emailInput = form.elements.namedItem('email');
  const email = emailInput ? emailInput.value : '';
  const password = passwordInput ? passwordInput.value : '';
  
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    
    const data = await response.json();
    
    if (data.success) {
      if (data.redirect_url) {
        window.location.assign(data.redirect_url);
      } else {
        redirectToDashboard(data.user);
      }
    } else if (data.verification_required && document.getElementById('verifyEmailDialog')) {
      openVerificationDialog(data.email || email, 'signin');
    } else {
      showToast(data.message || 'Login failed', 'error');
    }
  } catch (error) {
    showToast('Connection error. Please try again.', 'error');
  } finally {
    btn.classList.remove('loading');
    btn.innerText = originalText;
    btn.disabled = false;
  }
}

async function handleResidentSignup(event) {
  event.preventDefault(); 
  const form = event.target;
  const btn = form.querySelector('.form-submit-btn');
  const originalText = btn.innerText;
  
  btn.classList.add('loading');
  btn.innerText = 'Creating account...';
  btn.disabled = true;
  
  const inputs = form.querySelectorAll('input');
  const fullName = inputs[0].value;
  const email = inputs[1].value;
  const phone = inputs[2].value;
  const password = inputs[3].value;
  const societyName = inputs[4].value;
  const flatNumber = (inputs[5]?.value || '').toUpperCase(); // Force Uppercase
  
  const roleBtn = form.querySelector('.role-toggle .role-btn.active');
  const role = roleBtn ? roleBtn.textContent.toLowerCase() : 'resident';
  
  try {
    const response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: fullName, email, phone, password,
        user_type: 'resident', role, society_name: societyName, flat_number: flatNumber
      })
    });
    
    const data = await response.json();
    
    if (data.success && data.verification_required) {
      form.reset();
      form.querySelector('.role-btn').click();
      openVerificationDialog(email, data.verification_email_status, true);
    } else if (data.success) {
      if (data.requires_approval || !data.user || data.user.is_approved === false) {
        form.reset();
        form.querySelector('.role-btn').click();
        showToast(data.message || 'Request submitted. Waiting for society admin approval.', 'success');
      } else {
        showToast('Account created successfully! Redirecting...', 'success');
        setTimeout(() => { redirectToDashboard(data.user); }, 1000);
      }
    } else {
      showToast(data.message || 'Signup failed', 'error');
    }
  } catch (error) {
    showToast('Connection error. Please try again.', 'error');
  } finally {
    btn.classList.remove('loading');
    btn.innerText = originalText;
    btn.disabled = false;
  }
}

let selectedBusinessSocieties = [];
let allSocietiesCache = [];

async function fetchAllSocieties() {
  try {
    const response = await fetch('/api/societies?search=');
    const data = await response.json();
    if (data.success) {
      allSocietiesCache = data.societies || [];
      return allSocietiesCache;
    }
  } catch (error) {
    console.error('Error fetching societies:', error);
  }
  return [];
}

function renderSocietyCheckboxList(societies, searchTerm = '') {
  const listContainer = document.getElementById('societyCheckboxList');
  if (!listContainer) return;

  const filtered = searchTerm
    ? societies.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
    : societies;

  if (filtered.length === 0) {
    listContainer.innerHTML = `<div class="society-empty-msg">No societies found. <a onclick="navigateToLogin('register', 'resident')" style="color:var(--brand);cursor:pointer;font-weight:600;">Register your society</a></div>`;
    return;
  }

  listContainer.innerHTML = filtered.map(society => {
    const isChecked = selectedBusinessSocieties.some(s => s.id === society.id);
    const safeId = Number(society.id);
    const safeName = escapeHtml(society.name);
    const safeAddr = escapeHtml(society.address || 'Address not available');
    return `
      <label class="society-checkbox-item">
        <input type="checkbox" value="${safeId}" data-name="${safeName}" ${isChecked ? 'checked' : ''} onchange="handleSocietyCheckboxChange(this)">
        <div class="society-checkbox-info">
          <div class="society-checkbox-name">${safeName}</div>
          <div class="society-checkbox-address">${safeAddr}</div>
        </div>
      </label>
    `;
  }).join('');
}

function handleSocietyCheckboxChange(checkbox) {
  toggleSocietySelection(Number(checkbox.value), checkbox.dataset.name || '');
}

function toggleSocietySelection(id, name) {
  const existingIndex = selectedBusinessSocieties.findIndex(s => s.id === id);
  if (existingIndex >= 0) {
    selectedBusinessSocieties.splice(existingIndex, 1);
  } else {
    selectedBusinessSocieties.push({ id, name });
  }
  renderSelectedSocietiesTags();
}

function renderSelectedSocietiesTags() {
  const tagsContainer = document.getElementById('selectedSocietiesTags');
  if (!tagsContainer) return;

  tagsContainer.innerHTML = selectedBusinessSocieties.map(society => `
    <span class="society-tag">
      ${escapeHtml(society.name)}
      <button type="button" class="society-tag-remove" onclick="removeSocietySelection(${Number(society.id)})">&times;</button>
    </span>
  `).join('');
}

function removeSocietySelection(id) {
  selectedBusinessSocieties = selectedBusinessSocieties.filter(s => s.id !== id);
  renderSelectedSocietiesTags();
  renderSocietyCheckboxList(allSocietiesCache, document.getElementById('businessSocietySearchInput')?.value || '');
}

async function initBusinessSocietyMultiSelect() {
  const listContainer = document.getElementById('societyCheckboxList');
  const searchInput = document.getElementById('businessSocietySearchInput');
  
  if (!listContainer || !searchInput) return;

  listContainer.innerHTML = '<div class="society-loading-msg">Loading societies...</div>';
  
  const societies = await fetchAllSocieties();
  renderSocietyCheckboxList(societies);

  searchInput.addEventListener('input', (e) => {
    renderSocietyCheckboxList(allSocietiesCache, e.target.value);
  });
}

async function handleBusinessSignup(event) {
  event.preventDefault(); 
  const form = event.target;
  const btn = form.querySelector('.form-submit-btn');
  const originalText = btn.innerText;
  
  btn.classList.add('loading');
  btn.innerText = 'Registering...';
  btn.disabled = true;
  
  const inputs = form.querySelectorAll('input:not(#businessSocietySearchInput):not([type="checkbox"])');
  
  const businessName = inputs[0].value;
  const fullName = inputs[1].value;
  const email = inputs[2].value;
  const phone = inputs[3].value;
  const password = inputs[4].value;
  const businessCategory = inputs[5].value;
  
  
  try {
    const response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: fullName, email, phone, password,
        user_type: 'business', role: 'business',
        business_name: businessName, business_category: businessCategory, business_description: ''
      })
    });
    
    const data = await response.json();
    
    if (data.success && data.verification_required) {
      form.reset();
      openVerificationDialog(email, data.verification_email_status);
    } else if (data.success) {
      showToast(data.message, 'success');
      setTimeout(() => { redirectToDashboard(data.user); }, 1000);
    } else {
      showToast(data.message || 'Registration failed', 'error');
    }
  } catch (error) {
    showToast('Connection error. Please try again.', 'error');
  } finally {
    btn.classList.remove('loading');
    btn.innerText = originalText;
    btn.disabled = false;
  }
}

async function handleSocietyRegister(event) {
  event.preventDefault(); 
  const form = event.target;
  const btn = form.querySelector('.form-submit-btn');
  const originalText = btn.innerText;
  
  btn.classList.add('loading');
  btn.innerText = 'Registering society...';
  btn.disabled = true;
  
  const fields = Object.fromEntries(new FormData(form));
  for (const name of Object.keys(fields)) {
    if (name !== 'password') fields[name] = fields[name].trim();
  }
  try {
    const response = await fetch('/api/register-society', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields)
    });

    const data = await response.json();
    
    if (data.success && data.verification_required) {
      form.reset();
      openVerificationDialog(fields.admin_email, data.verification_email_status);
    } else if (data.success) {
      showToast('Society registered successfully! Redirecting...', 'success');
      setTimeout(() => { redirectToDashboard(data.user); }, 1000);
    } else {
      showToast(data.message || 'Registration failed', 'error');
    }
  } catch (error) {
    showToast('Connection error. Please try again.', 'error');
  } finally {
    btn.classList.remove('loading');
    btn.innerText = originalText;
    btn.disabled = false;
  }
}

async function handleContactFormSubmit(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        const response = await fetch('/api/contact', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.fromEntries(new FormData(form)))
        });
        const outcome = await response.json();
        if (!response.ok) throw new Error(outcome.message);
        showToast(outcome.message, 'success');
        form.reset();
    } catch (error) {
        showToast(error.message || 'Could not send the message.', 'error');
    } finally {
        button.disabled = false;
    }
}


// --- Panel Logic ---
function toggleSidebar() {
  const isOpen = appSidebar.classList.contains('active');
  closeAllPanels();
  const menuButton = document.getElementById('menuBtn');
  if (!isOpen) {
    appSidebar.inert = false;
    appSidebar.classList.add('active');
    sidebarOverlay.classList.add('active');
    menuButton.setAttribute('aria-expanded', 'true');
    menuButton.setAttribute('aria-label', 'Close menu');
    appSidebar.querySelector('.public-sidebar-close').focus();
  } else {
    menuButton.focus();
  }
}
function toggleNotifications() {
  const isOpen = notificationPanel.classList.contains('active');
  closeAllPanels();
  if (!isOpen) { notificationPanel.classList.add('active'); notificationOverlay.classList.add('active'); }
}

// --- Layout Fix ---
function setSidebarPosition() {
  const header = document.querySelector('.site-header');
  if (header && appSidebar && sidebarOverlay) {
    const h = header.offsetHeight;
    appSidebar.style.top = sidebarOverlay.style.top = notificationPanel.style.top = notificationOverlay.style.top = `${h}px`;
    appSidebar.style.height = sidebarOverlay.style.height = notificationPanel.style.height = notificationOverlay.style.height = `calc(100vh - ${h}px)`;
  }
}
window.addEventListener('load', setSidebarPosition);
window.addEventListener('resize', setSidebarPosition);

// --- LOGIN FORM STATE LOGIC ---
let currentAuthMode = 'signin';
let currentUserType = 'resident';

function updateActiveForm() {
  const forms = {
    residentSignIn: document.getElementById('residentSignInForm'),
    residentSignUp: document.getElementById('residentSignUpForm'),
    businessSignIn: document.getElementById('businessSignInForm'),
    businessSignUp: document.getElementById('businessSignUpForm'),
    societyRegister: document.getElementById('societyRegisterForm')
  };
  const cardTitle = document.getElementById('cardTitle');
  const userTypeToggle = document.getElementById('userTypeToggle');

  Object.values(forms).forEach(f => f?.classList.remove('active'));

  if (currentAuthMode === 'register') {
    userTypeToggle.style.display = 'none';
    forms.societyRegister?.classList.add('active');
    cardTitle.textContent = 'Register Your Society';
  } else {
    userTypeToggle.style.display = 'flex';
    if (currentAuthMode === 'signin') {
      if (currentUserType === 'resident') {
        forms.residentSignIn?.classList.add('active');
        cardTitle.textContent = 'Resident/Admin Sign In';
      } else {
        forms.businessSignIn?.classList.add('active');
        cardTitle.textContent = 'Business Sign In';
      }
    } else {
      if (currentUserType === 'resident') {
        forms.residentSignUp?.classList.add('active');
        cardTitle.textContent = 'Join Your Society';
      } else {
        forms.businessSignUp?.classList.add('active');
        cardTitle.textContent = 'Register Your Business';
        initBusinessSocietyMultiSelect();
      }
    }
  }

  const authBtns = document.querySelectorAll('#authModeToggle .toggle-btn');
  authBtns.forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('onclick').includes(`'${currentAuthMode}'`));
  });
  const typeBtns = document.querySelectorAll('#userTypeToggle .toggle-btn');
  typeBtns.forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('onclick').includes(`'${currentUserType}'`));
  });
}

function setAuthMode(mode) { currentAuthMode = mode; updateActiveForm(); }
function setUserType(type) { currentUserType = type; updateActiveForm(); }

function setRole(btn, role) {
  // 1. Handle button styling
  const parent = btn.parentElement;
  parent.querySelectorAll('.role-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  // 2. Handle Guard Logic (Hide Flat Number)
  const form = btn.closest('form');
  const flatGroup = form.querySelector('#residentFlatGroup');
  const flatInput = flatGroup.querySelector('input');

  if (role === 'guard') {
    flatGroup.style.display = 'none';
    flatInput.removeAttribute('required');
  } else {
    flatGroup.style.display = 'flex';
    flatInput.setAttribute('required', 'true');
  }
}

// --- Demo Popup Logic ---

function visitDemo(type) {
  const allowed = ['resident', 'admin', 'guard', 'business'];
  if (allowed.includes(type)) {
    window.location.href = `/demo_${type}`;
  }
}

// --- Email Verification and Password Recovery ---
function setAuthFeedback(form, message = '', isError = false) {
  const feedback = form.querySelector('.auth-feedback');
  feedback.textContent = message;
  feedback.dataset.error = String(isError);
}

async function postAuthForm(path, payload) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Something went wrong. Please try again.');
  }
  return data;
}

function accountEmail(value) {
  return typeof value === 'string' && value.includes('@') ? value.trim() : '';
}

function openVerificationDialog(email = '', outcome = '', approvalRequired = false) {
  const dialog = document.getElementById('verifyEmailDialog');
  if (!dialog) return;
  const form = document.getElementById('resendVerificationForm');
  const instructions = {
    sent: 'We sent a verification link. Open it to verify your email; check spam or junk if you don’t see it.',
    failed: 'Your account was created, but we couldn’t send the verification email. Try resending it below.',
    not_configured: 'Your account was created, but verification email is temporarily unavailable. Try resending later.',
    signin: 'Verify your email address before signing in. Use the link in your inbox or request a new one below.'
  };
  dialog.querySelector('#verifyEmailTitle').textContent = outcome === 'sent' ? 'Check your inbox' : 'Verify your email';
  dialog.querySelector('#verifyEmailInstructions').textContent =
    (instructions[outcome] || 'Enter the email you used to sign up. If verification is pending, we’ll send a new link.') +
    (approvalRequired ? ' Your society admin also needs to approve your request before you can sign in.' : '');
  form.elements.email.value = accountEmail(email);
  setAuthFeedback(form);
  if (!dialog.open) dialog.showModal();
  form.elements.email.focus();
}

function showForgotPasswordModal(email = '', token = '') {
  const dialog = document.getElementById('forgotPasswordDialog');
  if (!dialog) return;
  const form = document.getElementById('requestResetForm');
  form.elements.email.value = accountEmail(email);
  setAuthFeedback(form);
  if (!dialog.open) dialog.showModal();
  if (token) {
    showResetCodeForm(token);
  } else {
    document.getElementById('confirmResetForm').reset();
    document.getElementById('confirmResetForm').hidden = true;
    form.hidden = false;
    form.elements.email.focus();
  }
}

function showResetCodeForm(token = '', notice = '') {
  const form = document.getElementById('confirmResetForm');
  form.reset();
  form.elements.token.value = token;
  document.getElementById('resetCodeGroup').hidden = Boolean(token);
  document.getElementById('resetInstructions').textContent = token
    ? 'Choose a new password. Use at least 8 characters.'
    : 'Enter the reset code from your email. Use at least 8 characters for your new password.';
  setAuthFeedback(form, notice);
  document.getElementById('requestResetForm').hidden = true;
  form.hidden = false;
  form.elements[token ? 'new_password' : 'token'].focus();
}

function initAuthDialogs() {
  const verify = document.getElementById('verifyEmailDialog');
  const recovery = document.getElementById('forgotPasswordDialog');
  const requestReset = document.getElementById('requestResetForm');
  const confirmReset = document.getElementById('confirmResetForm');

  for (const dialog of [verify, recovery].filter(Boolean)) {
    dialog.querySelector('[data-close-auth]').addEventListener('click', () => dialog.close());
  }

  function onSubmit(form, run) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      setAuthFeedback(form);
      try {
        await run();
      } catch (error) {
        setAuthFeedback(form, error instanceof TypeError ? 'Connection error. Please try again.' : error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  const resend = document.getElementById('resendVerificationForm');
  if (resend) onSubmit(resend, async () => {
    const data = await postAuthForm('/api/resend-verification', { email: resend.elements.email.value.trim() });
    setAuthFeedback(resend, data.message || 'If verification is pending, check your email for a new link.');
  });

  if (!recovery) return;
  recovery.addEventListener('close', () => confirmReset.reset());
  document.getElementById('useResetCode').addEventListener('click', () => showResetCodeForm());
  document.getElementById('requestAnotherReset').addEventListener('click', () => showForgotPasswordModal(requestReset.elements.email.value));

  onSubmit(requestReset, async () => {
    const data = await postAuthForm('/api/forgot-password', { email: requestReset.elements.email.value.trim() });
    if (recovery.open) showResetCodeForm('', data.message || 'If the account exists, check your inbox for reset instructions.');
  });

  onSubmit(confirmReset, async () => {
    const fields = confirmReset.elements;
    if (fields.new_password.value !== fields.confirm_password.value) {
      throw new Error('The two passwords don’t match.');
    }
    const data = await postAuthForm('/api/reset-password', {
      token: fields.token.value.trim(),
      new_password: fields.new_password.value
    });
    recovery.close();
    showToast(data.message || 'Password updated. You can now sign in.', 'success');
  });
}

// --- Back Button Handling with History API ---
let navigationStack = ['landing'];
let currentViewState = 'landing';
let backPressCount = 0;
let lastBackPressTime = 0;

function initHistoryNavigation() {
    window.history.replaceState({ view: 'landing' }, '', window.location.pathname);
    
    window.addEventListener('popstate', (event) => {
        if (event.state && event.state.view) {
            handleHistoryNavigation(event.state.view);
        } else {
            handleExitConfirmation();
        }
    });
}

function handleHistoryNavigation(viewState) {
    if (viewState === 'landing') {
        if (currentViewState === 'landing') {
            handleExitConfirmation();
        } else {
            navigateToHomeInternal();
        }
    } else if (viewState === 'login') {
        if (currentViewState === 'login') {
            navigateToHomeInternal();
            pushHistoryState('landing');
        } else {
            showLoginViewInternal();
        }
    } else if (viewState === 'info') {
        showInfoViewInternal();
    }
}

function handleExitConfirmation() {
    const now = Date.now();
    if (now - lastBackPressTime < 2000) {
        backPressCount++;
    } else {
        backPressCount = 1;
    }
    lastBackPressTime = now;
    
    if (backPressCount >= 2) {
        window.history.back();
    } else {
        showToast('Press back again to exit', 'info');
        pushHistoryState('landing');
    }
}

function pushHistoryState(viewState) {
    if (currentViewState !== viewState) {
        navigationStack.push(viewState);
        currentViewState = viewState;
        window.history.pushState({ view: viewState }, '', window.location.pathname);
    }
}

function navigateToHomeInternal() {
    closeAllPanels();
    hideAllViews();
    landingView.classList.add('active-view');
    currentViewState = 'landing';
    window.scrollTo(0, 0);
}

function showLoginViewInternal() {
    closeAllPanels();
    hideAllViews();
    loginView.classList.add('active-view');
    window.scrollTo(0, 0);
}

function showInfoViewInternal() {
    closeAllPanels();
    hideAllViews();
    infoView.classList.add('active-view');
    window.scrollTo(0, 0);
}

const originalNavigateToLogin = navigateToLogin;
navigateToLogin = function(mode, type, allowResume = true) {
    const resume = document.body.dataset.resumeDashboard;
    if (mode === 'signin' && resume && allowResume) {
        window.location.assign(resume);
        return;
    }
    closeAllPanels();
    hideAllViews();
    loginView.classList.add('active-view');
    setAuthMode(mode);
    if (type && mode !== 'register') { setUserType(type); }
    pushHistoryState('login');
    window.scrollTo(0, 0);
};

const originalNavigateToHome = navigateToHome;
navigateToHome = function() {
    navigateToHomeInternal();
    pushHistoryState('landing');
};

const originalNavigateToInfo = navigateToInfo;
navigateToInfo = function(pageKey) {
    closeAllPanels();
    hideAllViews();
    const data = pageData[pageKey];
    if (data) {
        document.getElementById('pageTitle').innerText = data.title;
        document.getElementById('pageSubtitle').innerText = data.subtitle;
        document.getElementById('pageContent').innerHTML = data.content;
        infoView.classList.add('active-view');
        pushHistoryState('info');
        window.scrollTo(0, 0);
    }
};

// --- Society Search ---
function setupSocietySearch() {
  const input = document.getElementById('signup-society-search');
  if (!input) return;
  const picker = input.closest('.society-picker');
  const panel = picker.querySelector('.society-picker-panel');
  const list = document.getElementById('signup-society-results');
  const status = document.getElementById('signup-society-status');
  const register = picker.querySelector('.society-picker-register');
  let timer, pending, version = 0, results = [], active = -1, selectedName = '';
  let composing = false;

  function announce(message) {
    status.textContent = message;
  }
  function clearResults() {
    results = [];
    active = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
    list.replaceChildren();
    list.hidden = true;
  }
  function close() {
    version++;
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    clearResults();
    announce('');
    register.hidden = true;
    panel.hidden = true;
  }
  function choose(index) {
    const choice = results[index];
    if (!choice) return;
    selectedName = choice.name;
    input.value = choice.name;
    close();
    input.focus();
    // Keep the live region mounted for confirmation without reopening the results.
    panel.hidden = false;
    announce('Selected ' + choice.name + '.');
  }
  function highlight(index) {
    active = index;
    for (const [i, element] of [...list.children].entries()) {
      element.setAttribute('aria-selected', String(i === active));
    }
    const element = list.children[active];
    if (element) {
      input.setAttribute('aria-activedescendant', element.id);
      const target = element.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      if (target.top < bounds.top) list.scrollTop -= bounds.top - target.top;
      if (target.bottom > bounds.bottom) list.scrollTop += target.bottom - bounds.bottom;
    }
  }
  async function search(term, requestVersion) {
    pending = new AbortController();
    const controller = pending;
    try {
      const response = await fetch('/api/societies?' + new URLSearchParams({search:term}), {signal:controller.signal});
      const data = await response.json();
      if (requestVersion !== version || document.activeElement !== input) return;
      if (!response.ok || !data.success || !Array.isArray(data.societies)) throw new Error();
      results = data.societies.filter(item => typeof item.name === 'string' && item.name.trim()).slice(0, 8);
      if (!results.length) {
        announce('No matching societies. Try a different spelling or register your society.');
        register.hidden = false;
        return;
      }
      announce(results.length === 1 ? '1 match' : results.length + ' matches shown');
      results.forEach((item, index) => {
        const option = document.createElement('li');
        option.id = 'signup-society-option-' + index;
        option.className = 'society-picker-option';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const name = document.createElement('strong');
        name.textContent = item.name;
        option.append(name);
        if (typeof item.address === 'string' && item.address.trim()) {
          const subtitle = document.createElement('span');
          subtitle.textContent = item.address;
          option.append(subtitle);
        }
        option.addEventListener('pointerdown', event => { if (event.pointerType === 'mouse') event.preventDefault(); });
        option.addEventListener('click', () => choose(index));
        list.append(option);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    } catch (error) {
      if (error.name === 'AbortError' || requestVersion !== version) return;
      announce('Search is unavailable. Try again or enter your exact society name.');
    } finally {
      if (pending === controller) pending = undefined;
    }
  }
  function queueSearch() {
    close();
    const term = input.value.trim();
    if (term.length < 2 || composing) return;
    panel.hidden = false;
    announce('Searching societies…');
    const requestVersion = version;
    timer = setTimeout(() => search(term, requestVersion), 200);
  }
  input.addEventListener('compositionstart', () => { composing = true; close(); });
  input.addEventListener('compositionend', () => { composing = false; selectedName = ''; queueSearch(); });
  input.addEventListener('input', () => { selectedName = ''; if (!composing) queueSearch(); });
  input.addEventListener('focus', () => { if (input.value !== selectedName && input.value.trim().length >= 2) queueSearch(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing || composing) return;
    if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); close(); return; }
    if (list.hidden || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(active < 0 ? (event.key === 'ArrowDown' ? 0 : results.length - 1)
        : (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      choose(active);
    }
  });
  picker.addEventListener('focusout', () => {
    setTimeout(() => { if (!picker.contains(document.activeElement)) close(); }, 0);
  });
  document.addEventListener('pointerdown', event => { if (!picker.contains(event.target)) close(); });
  input.form.addEventListener('reset', () => { selectedName = ''; close(); });
  register.addEventListener('click', () => { close(); navigateToLogin('register', 'resident'); });
}

// --- Initial Setup ---
document.addEventListener('DOMContentLoaded', () => {
    sidebarOverlay.addEventListener('click', toggleSidebar);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && appSidebar.classList.contains('active')) toggleSidebar();
    });
    initAuthDialogs();
    notificationOverlay.addEventListener('click', toggleNotifications);
    updateActiveForm();
    setupSocietySearch();
    const params = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    initHistoryNavigation();
    const verifyAction = params.get('verify') === '1' && document.getElementById('verifyEmailDialog');
    const resetAction = params.get('reset') === '1' && document.getElementById('forgotPasswordDialog');
    const authAction = Boolean(verifyAction || resetAction);
    if (params.get('signin') === '1' || authAction) {
      navigateToLogin('signin', 'resident', !authAction);
    }
    if (verifyAction) openVerificationDialog();
    if (resetAction) showForgotPasswordModal('', fragment.get('recovery') || '');
    if (params.get('pending_approval') === '1') {
      showToast('Your account is pending admin approval.', 'error');
    }
});
