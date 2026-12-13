(() => {
    const navigation = document.getElementById('sidebar-nav');
    const menuButton = document.getElementById('hamburger-btn');
    const views = [...document.querySelectorAll('.site .view-section')];
    const links = [...navigation.querySelectorAll('[data-workspace-view]')];

    function updateNavigation() {
        const active = views.find(view => view.classList.contains('active-view'));
        const currentView = active?.id === 'individual-chat-view' ? 'residents-chat-view' : active?.id;
        for (const link of links) {
            if (link.dataset.workspaceView === currentView) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        }
        const open = navigation.classList.contains('is-open');
        menuButton.setAttribute('aria-expanded', String(open));
        menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    }

    menuButton.setAttribute('aria-controls', navigation.id);
    const observer = new MutationObserver(updateNavigation);
    for (const view of [...views, navigation]) {
        observer.observe(view, {attributes: true, attributeFilter: ['class']});
    }
    updateNavigation();

    document.addEventListener('keydown', event => {
        const target = event.target;
        if (target.matches('.service-card[role="button"]') && ['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            target.click();
        }
        if (event.key === 'Escape' && navigation.classList.contains('is-open')) {
            menuButton.click();
            menuButton.focus();
        }
    });
})();
