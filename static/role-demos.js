'use strict';

// Intentionally local only: demo actions never call application APIs.
document.querySelectorAll('.demo-simulate').forEach((button) => {
    button.addEventListener('click', () => {
        const feedback = button.closest('.demo-action').querySelector('.demo-feedback');
        feedback.textContent = button.dataset.confirmation;
        button.disabled = true;
    });
});
