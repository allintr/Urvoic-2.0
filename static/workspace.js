(() => {
    const navigation = document.getElementById('sidebar-nav'), menu = document.getElementById('hamburger-btn');
    const site = document.querySelector('.workspace > .site');
    if (!navigation || !menu || !site) return;
    const views = [...site.querySelectorAll('.view-section')], links = [...navigation.querySelectorAll('[data-workspace-view]')];
    const context = document.createElement('span');
    context.className = 'workspace-current-page';
    site.querySelector('.header-actions')?.before(context);
    const skip = document.createElement('a');
    skip.className = 'workspace-skip';
    skip.textContent = 'Skip to workspace content';
    skip.href = '#active-workspace-content';
    document.body.prepend(skip);
    const current = () => views.find(view => view.classList.contains('active-view'));
    const names = {search:'Search workspace',bell:'Notifications','arrow-left':'Back',x:'Close',plus:'Add',send:'Send message'};
    function updateNavigation() {
        const active = current(), id = active?.id === 'individual-chat-view' ? 'residents-chat-view' : active?.id;
        for (const link of links) {
            if (link.dataset.workspaceView === id) link.setAttribute('aria-current','page');
            else link.removeAttribute('aria-current');
        }
        context.textContent = links.find(link => link.hasAttribute('aria-current'))?.textContent.trim() || active?.querySelector('h1')?.textContent.trim() || '';
        const open = navigation.classList.contains('is-open');
        menu.setAttribute('aria-expanded', String(open));
        menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
        for (const button of site.querySelectorAll('button:not([aria-label])')) {
            if (button.textContent.trim()) continue;
            const icon = button.querySelector('[data-lucide]')?.getAttribute('data-lucide');
            if (names[icon]) button.setAttribute('aria-label', names[icon]);
        }
    }
    menu.setAttribute('aria-controls', navigation.id);
    navigation.addEventListener('click', event => {
        if (event.target.closest('[data-workspace-view], .btn-view-profile') && navigation.classList.contains('is-open')) menu.click();
    });
    for (const view of [...views,navigation]) new MutationObserver(updateNavigation).observe(view,{attributes:true,attributeFilter:['class']});
    skip.addEventListener('click', event => {
        event.preventDefault();
        const active = current(), element = active?.querySelector('main') || active;
        if (element) { element.tabIndex = -1; element.focus(); }
    });
    document.addEventListener('keydown', event => {
        if (event.target.matches('.service-card[role="button"]:not([data-ui-action])') && ['Enter',' '].includes(event.key)) { event.preventDefault(); event.target.click(); }
        if (event.key === 'Escape' && navigation.classList.contains('is-open')) { menu.click(); menu.focus(); }
    });
    updateNavigation();
})();
