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
    const submit = billForm.querySelector('button');
    submit.disabled = true;
    try {
        const fields = Object.fromEntries(new FormData(billForm));
        fields.recipient_id = Number(fields.recipient_id);
        const result = await api('/api/platform-bills', 'POST', fields);
        billingStatus.textContent = result.message;
        billForm.reset();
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
            detail.textContent = [bill.society, bill.payer_name, bill.status === 'paid' ? 'Paid' : 'Pending',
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
                    submit.disabled = true;
                    try {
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
        setRows('memberships', overview.memberships.map(item => makeRow(item.business, item.society, [
            action('Revoke', '/api/super-admin/business-memberships/' + item.id, 'DELETE', null, {
                title: 'Revoke membership?',
                message: `${item.business} will lose its approved placement in ${item.society}.`,
                confirmLabel: 'Revoke membership', destructive: true
            })
        ])));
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
