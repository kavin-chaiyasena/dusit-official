document.addEventListener('DOMContentLoaded', () => {

    const gallery = document.getElementById('gallery');

    const overlay = document.createElement('div');
    overlay.className = 'gallery-lightbox';

    const lightboxImage = document.createElement('img');
    lightboxImage.className = 'gallery-lightbox-image';
    lightboxImage.alt = '';

    const caption = document.createElement('p');
    caption.className = 'gallery-lightbox-caption';

    const closeButton = document.createElement('button');
    closeButton.className = 'gallery-lightbox-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Close');
    closeButton.textContent = '✕';

    overlay.append(lightboxImage, caption, closeButton);

    let currentLink = null;

    function open (link) {

        currentLink = link;

        lightboxImage.setAttribute('src', link.getAttribute('href'));
        lightboxImage.setAttribute(
            'alt',
            link.querySelector('img')
                ? link.querySelector('img').getAttribute('alt')
                : ''
        );

        document.body.appendChild(overlay);
        document.body.classList.add('gallery-lightbox-open');

        closeButton.focus();

    }

    function close () {

        if (!overlay.parentNode) {
            return;
        }

        overlay.parentNode.removeChild(overlay);

        document.body.classList.remove('gallery-lightbox-open');

        currentLink = null;

    }

    function navigate (delta) {

        if (!gallery || !currentLink) {
            return;
        }

        const links = Array.from(
            gallery.querySelectorAll('.gallery-link')
        );

        const index = links.indexOf(currentLink);

        if (index === -1) {
            return;
        }

        const target =
            links[(index + delta + links.length) % links.length];

        open(target);

    }

    if (gallery) {

        gallery.addEventListener('click', (event) => {

            const link = event.target.closest('.gallery-link');

            if (!link) {
                return;
            }

            event.preventDefault();

            open(link);

        });

    }

    closeButton.addEventListener('click', close);

    overlay.addEventListener('click', (event) => {

        if (event.target === overlay) {
            close();
        }

    });

    document.addEventListener('keydown', (event) => {

        if (!overlay.parentNode) {
            return;
        }

        if (event.key === 'Escape') {
            close();
        }
        else if (event.key === 'ArrowRight') {
            navigate(1);
        }
        else if (event.key === 'ArrowLeft') {
            navigate(-1);
        }

    });

});
