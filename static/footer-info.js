/* Canonical public and Guard footer information and contact behavior. */
// --- Data for Info Pages ---
window.UrvoicInfoPages = {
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

window.handleContactFormSubmit = async function(event) {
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
        window.urvoicToast(outcome.message, 'success');
        form.reset();
    } catch (error) {
        window.urvoicToast(error.message || 'Could not send the message.', 'error');
    } finally {
        button.disabled = false;
    }
};
