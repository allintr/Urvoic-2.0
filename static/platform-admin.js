const state = document.getElementById('platform-status');
const search = document.getElementById('platform-search');
let overview;

function makeRow(title, detail, actions = []) {
    const row = document.createElement('article');
    row.className = 'platform-row';
    const text = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = title;
    const description = document.createElement('p');
    description.textContent = detail;
    text.append(name, description);
    row.append(text);
    if (actions.length) {
        const group = document.createElement('div');
        group.className = 'platform-actions';
        group.append(...actions);
        row.append(group);
    }
    return row;
}

function setRows(id, entries) {
    const region = document.getElementById('platform-' + id);
    if (entries.length) region.replaceChildren(...entries);
    else region.textContent = 'None to display.';
}

async function api(url, method = 'GET', body) {
    const response = await fetch(url, {
        method, body: body ? JSON.stringify(body) : undefined,
        headers: body ? {'Content-Type': 'application/json'} : undefined
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Request failed.');
    return result;
}

function action(label, url, method, body, confirmation) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.addEventListener('click', async () => {
        if (control.disabled || (confirmation && !await window.urvoicDialog.confirm(confirmation))) return;
        control.disabled = true;
        try {
            const result = await api(url, method, typeof body === 'function' ? body() : body);
            await refresh(result.message);
        } catch (error) {
            state.textContent = error.message;
            control.disabled = false;
        }
    });
    return control;
}

function drawAccounts() {
    if (!overview) return;
    const term = search.value.trim().toLowerCase();
    setRows('accounts', overview.accounts.filter(account =>
        [account.name, account.email, account.role, account.society].join(' ').toLowerCase().includes(term)
    ).map(account => makeRow(account.name,
        [account.email, account.role, account.society, account.approved ? 'Active' : 'Inactive'].filter(Boolean).join(' · '),
        [action(account.approved ? 'Suspend' : 'Enable', '/api/super-admin/accounts/' + account.id, 'PUT',
            {active: !account.approved}, account.approved ? {
                title: 'Suspend account?',
                message: `${account.name} will lose access to Urvoic until you enable this account again.`,
                confirmLabel: 'Suspend account', destructive: true
            } : null)])));
}

const billForm = document.getElementById('platform-bill-form');
const billingStatus = document.getElementById('platform-bill-status');
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

const billRecipientType = document.getElementById('platform-bill-type');
const societyBillPicker = document.getElementById('platform-bill-admin');
const businessBillPicker = document.getElementById('platform-bill-business');

function syncPlatformBillRecipient() {
    const businessMode = billRecipientType.value === 'business';
    document.getElementById('platform-bill-admin-field').hidden = businessMode;
    document.getElementById('platform-bill-business-field').hidden = !businessMode;
    societyBillPicker.disabled = businessMode;
    businessBillPicker.disabled = !businessMode;
}

async function loadBusinessBillRecipients() {
    const selected = businessBillPicker.value;
    try {
        const {businesses} = await api('/api/super-admin/business-bill-recipients');
        businessBillPicker.replaceChildren(new Option(businesses.length ? 'Select a business' : 'No active businesses', ''),
            ...businesses.map(item => new Option([item.name, item.owner !== item.name ? item.owner : '', item.email]
                .filter(Boolean).join(' · '), item.id)));
        if ([...businessBillPicker.options].some(option => option.value === selected)) businessBillPicker.value = selected;
    } catch (error) {
        businessBillPicker.replaceChildren(new Option('Business accounts could not load', ''));
        billingStatus.textContent = error.message;
    }
}

billRecipientType.addEventListener('change', () => {
    syncPlatformBillRecipient();
    if (billRecipientType.value === 'business') void loadBusinessBillRecipients();
});
syncPlatformBillRecipient();

function drawSocietyDirectory() {
    const picker = document.getElementById('platform-bill-admin');
    const selected = picker.value;
    const contacts = new Map();
    overview.society_admins.forEach(admin => {
        if (!contacts.has(admin.society)) contacts.set(admin.society, []);
        contacts.get(admin.society).push(admin);
    });
    picker.replaceChildren(new Option('Select a society admin', ''), ...overview.society_admins.filter(admin => admin.approved)
        .map(admin => new Option(admin.society + ' · ' + admin.name, admin.id)));
    if ([...picker.options].some(option => option.value === selected)) picker.value = selected;
    setRows('societies', overview.societies.map(society => {
        const row = makeRow(society.name, 'Society #' + society.id);
        for (const admin of contacts.get(society.name) || []) {
            const line = document.createElement('div');
            line.className = 'society-admin-contact';
            const detail = document.createElement('span');
            detail.textContent = admin.name + (admin.primary ? ' · Primary admin' : '') + (admin.approved ? '' : ' · Inactive');
            const email = document.createElement('a');
            email.href = 'mailto:' + admin.email;
            email.textContent = admin.email;
            line.append(detail, email);
            if (admin.phone) {
                const phone = document.createElement('a');
                phone.href = 'tel:' + admin.phone.replace(/[^+0-9]/g, '');
                phone.textContent = admin.phone;
                line.append(phone);
            }
            if (admin.approved) {
                const bill = document.createElement('button');
                bill.type = 'button';
                bill.textContent = 'Create bill';
                bill.addEventListener('click', () => {
                    billRecipientType.value = 'society_admin';
                    syncPlatformBillRecipient();
                    picker.value = String(admin.id);
                    billForm.scrollIntoView({block: 'center'});
                    billForm.elements.title.focus();
                });
                line.append(bill);
            }
            row.firstElementChild.append(line);
        }
        return row;
    }));
}

billForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = billForm.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
        const fields = Object.fromEntries(new FormData(billForm));
        fields.recipient_id = Number(fields.recipient_id);
        const result = await api('/api/platform-bills', 'POST', fields);
        billingStatus.textContent = result.message;
        billForm.reset();
        billRecipientType.value = fields.recipient_type;
        syncPlatformBillRecipient();
        await loadPlatformBills();
    } catch (error) {
        billingStatus.textContent = error.message;
    } finally {
        submit.disabled = false;
    }
});

async function loadPlatformBills() {
    const list = document.getElementById('platform-bill-list');
    try {
        const {bills} = await api('/api/platform-bills');
        const pending = bills.filter(bill => bill.status === 'pending');
        const paid = bills.filter(bill => bill.status === 'paid');
        const summary = document.getElementById('platform-bill-summary');
        summary.textContent = rupees.format(pending.reduce((total, bill) => total + bill.amount, 0)) +
            ' outstanding · ' + rupees.format(paid.reduce((total, bill) => total + bill.amount, 0)) + ' received';
        list.replaceChildren(...bills.map(bill => {
            const item = document.createElement('li');
            const label = document.createElement('strong');
            label.textContent = bill.description + ' · ' + rupees.format(bill.amount);
            const detail = document.createElement('p');
            const payer = bill.recipient_type === 'business' ?
                ['Business', bill.business_name, bill.business_name !== bill.payer_name ? bill.payer_name : ''] :
                ['Society admin', bill.society, bill.payer_name];
            detail.textContent = [...payer, bill.status === 'paid' ? 'Paid' : 'Pending',
                bill.status === 'paid' ? bill.method?.replaceAll('_', ' ') : 'Due ' + bill.due_date].filter(Boolean).join(' · ');
            item.append(label, detail);
            if (bill.status === 'pending') {
                const form = document.createElement('form');
                const methods = document.createElement('select');
                methods.setAttribute('aria-label', 'Payment method');
                methods.required = true;
                methods.append(new Option('Received via…', ''), new Option('Bank transfer', 'bank_transfer'),
                    new Option('UPI', 'upi'), new Option('Cash', 'cash'));
                const submit = document.createElement('button');
                submit.type = 'submit';
                submit.textContent = 'Record received payment';
                form.append(methods, submit);
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    if (submit.disabled) return;
                    submit.disabled = true;
                    try {
                        if (!await window.urvoicDialog.confirm({
                            title: 'Record received payment?',
                            message: `Confirm Urvoic already received ${rupees.format(bill.amount)} for this bill. This does not collect money.`,
                            confirmLabel: 'Record payment',
                            cancelLabel: 'Cancel'
                        })) {
                            submit.disabled = false;
                            return;
                        }
                        const outcome = await api('/api/platform-bills/' + bill.id + '/record-payment', 'POST', {method: methods.value});
                        billingStatus.textContent = outcome.message;
                        await loadPlatformBills();
                    } catch (error) {
                        billingStatus.textContent = error.message;
                        submit.disabled = false;
                    }
                });
                item.append(form);
            }
            return item;
        }));
        if (!bills.length) list.textContent = 'No platform bills issued.';
    } catch {
        list.textContent = 'Platform bills could not load.';
    }
}

const membershipForm = document.getElementById('platform-membership-form');
const membershipStatus = document.getElementById('platform-assign-status');
const businessPicker = document.getElementById('platform-membership-business');
const societyPicker = document.getElementById('platform-membership-society');
const membershipSubmit = membershipForm.querySelector('[type="submit"]');
const membershipDate = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata'
});

function drawBusinessMemberships() {
    function updatePicker(picker, label, items, optionText) {
        const selected = picker.value;
        picker.replaceChildren(new Option(label, ''), ...items.map(item =>
            new Option(optionText(item), String(item.id))));
        if ([...picker.options].some(option => option.value === selected)) picker.value = selected;
    }
    updatePicker(businessPicker, 'Select an active business', overview.active_businesses,
        item => item.name + ' · ' + item.email);
    updatePicker(societyPicker, 'Select a society', overview.societies, item => item.name);
    membershipSubmit.disabled = membershipForm.dataset.submitting === '1'
        || !overview.active_businesses.length || !overview.societies.length;
    setRows('memberships', overview.memberships.map(item => makeRow(item.business,
        item.society + (item.provider_active ? '' : ' · Business suspended'), [
            action('Revoke', '/api/super-admin/business-memberships/' + item.id, 'DELETE', null, {
                title: 'Revoke membership?',
                message: `${item.business} will lose its approved placement in ${item.society}.`,
                confirmLabel: 'Revoke membership', destructive: true
            })
        ])));
    const labels = {assigned: 'Assigned', revoked: 'Revoked', restored: 'Restored'};
    setRows('membership-history', overview.membership_history.map(item => {
        const controls = item.can_restore ? [
            action('Restore membership', '/api/super-admin/business-memberships', 'POST', {
                business_id: item.business_id, society_id: item.society_id,
            }, {
                title: 'Restore membership?',
                message: `Give ${item.business} access to ${item.current_society} again?`,
                confirmLabel: 'Restore membership',
            })
        ] : [];
        const when = item.created_at ? membershipDate.format(new Date(item.created_at)) + ' IST' : '';
        return makeRow(item.business, [item.society, labels[item.event], when].filter(Boolean).join(' · '), controls);
    }));
}

membershipForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (membershipForm.dataset.submitting === '1' || !membershipForm.reportValidity()) return;
    membershipForm.dataset.submitting = '1';
    membershipSubmit.disabled = true;
    membershipStatus.textContent = '';
    const businessId = Number(businessPicker.value);
    const societyId = Number(societyPicker.value);
    try {
        const confirmed = await window.urvoicDialog.confirm({
            title: 'Assign business membership?',
            message: `Give ${businessPicker.selectedOptions[0].textContent} access to ${societyPicker.selectedOptions[0].textContent}?`,
            confirmLabel: 'Assign membership',
        });
        if (!confirmed) return;
        const result = await api('/api/super-admin/business-memberships', 'POST', {
            business_id: businessId, society_id: societyId,
        });
        membershipForm.reset();
        await refresh();
        membershipStatus.textContent = result.message;
    } catch (error) {
        membershipStatus.textContent = error.message;
    } finally {
        delete membershipForm.dataset.submitting;
        membershipSubmit.disabled = !overview?.active_businesses.length || !overview?.societies.length;
    }
});

async function refresh(message) {
    try {
        overview = await api('/api/super-admin/overview');
        setRows('requests', overview.requests.map(item => {
            const path = '/api/super-admin/business-requests/' + item.id;
            const picker = document.createElement('fieldset');
            const heading = document.createElement('legend');
            heading.textContent = 'Assign societies';
            picker.append(heading);
            for (const society of overview.societies) {
                const label = document.createElement('label');
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.value = society.id;
                label.append(input, document.createTextNode(society.name));
                picker.append(label);
            }
            return makeRow(item.name, item.email, [picker,
                action('Approve placement', path, 'POST', () => ({
                    action: 'approve',
                    society_ids: [...picker.querySelectorAll('input:checked')].map(input => Number(input.value)),
                })),
                action('Decline', path, 'POST', {action: 'reject'})
            ]);
        }));
        drawBusinessMemberships();
        drawSocietyDirectory();
        loadPlatformBills();
        drawAccounts();
        state.textContent = message || '';
    } catch (error) {
        state.textContent = error.message;
    }
}

search.addEventListener('input', drawAccounts);
document.getElementById('platform-sign-out').addEventListener('click', async () => {
    try {
        await api('/api/logout', 'POST');
        window.location.assign('/');
    } catch (error) {
        state.textContent = error.message;
    }
});
refresh();


const platformFeedbackRefresh = document.getElementById('platform-feedback-refresh');
const platformFeedbackStatus = document.getElementById('platform-feedback-status');
const platformFeedbackDate = new Intl.DateTimeFormat('en-IN', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata'});

async function loadPlatformFeedback() {
    if (platformFeedbackRefresh.disabled) return;
    platformFeedbackRefresh.disabled = true;
    platformFeedbackStatus.textContent = 'Loading ratings…';
    try {
        const result = await api('/api/super-admin/urvoic-feedback');
        document.getElementById('platform-feedback-average').textContent =
            result.average === null ? '—' : Number(result.average).toFixed(1) + ' / 5';
        document.getElementById('platform-feedback-total').textContent = Number(result.total).toLocaleString('en-IN');
        const rows = result.recent.map(rating => {
            const row = document.createElement('li');
            row.className = 'platform-row';
            const summary = document.createElement('div');
            const name = document.createElement('strong');
            name.textContent = rating.name || 'Urvoic account';
            const detail = document.createElement('p');
            if (rating.society) detail.append(rating.society);
            if (rating.created_at && !Number.isNaN(Date.parse(rating.created_at))) {
                if (rating.society) detail.append(' · ');
                const time = document.createElement('time');
                time.dateTime = rating.created_at;
                time.textContent = platformFeedbackDate.format(new Date(rating.created_at));
                detail.append(time);
            }
            summary.append(name);
            if (detail.hasChildNodes()) summary.append(detail);
            const score = document.createElement('span');
            score.className = 'platform-feedback-score';
            score.textContent = rating.rating + ' / 5';
            row.append(summary, score);
            return row;
        });
        document.getElementById('platform-feedback-list').replaceChildren(...rows);
        platformFeedbackStatus.textContent = rows.length ? '' : 'No Urvoic ratings yet.';
    } catch {
        platformFeedbackStatus.textContent = 'Could not load Urvoic ratings. Try Refresh.';
    } finally {
        platformFeedbackRefresh.disabled = false;
    }
}

platformFeedbackRefresh.addEventListener('click', loadPlatformFeedback);
void loadPlatformFeedback();
