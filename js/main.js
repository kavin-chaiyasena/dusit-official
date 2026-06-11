document.addEventListener('DOMContentLoaded', () => {
    const newsContainer = document.getElementById('news-container');
    const NEWS_REFRESH_MS = 5 * 60 * 1000;
    const NEWS_PREVIEW_LENGTH = 100;

    if (!newsContainer) return;

    async function fetchNews() {
        try {
            // Keep the current loading-state feel while the static JSON loads.
            await new Promise(resolve => setTimeout(resolve, 800));

            const response = await fetch('data/news.json', { cache: 'no-store' });
            if (!response.ok) throw new Error('Failed to fetch news');

            const rawNews = await response.json();
            if (!Array.isArray(rawNews)) throw new Error('News feed must be an array');

            const news = rawNews
                .map(normalizeNewsItem)
                .filter(item => item.title && item.content)
                .sort((a, b) => getDateValue(b.date) - getDateValue(a.date));

            renderNews(news);
        } catch (error) {
            console.error('Error loading news:', error);
            renderStatusMessage('Error loading news. Please try again later.', true);
        }
    }

    function normalizeNewsItem(item, index) {
        const id = item && item.id !== undefined ? String(item.id) : String(index + 1);

        return {
            id: id.replace(/[^a-zA-Z0-9_-]/g, '-'),
            title: item && item.title ? String(item.title) : 'Untitled update',
            date: item && item.date ? String(item.date) : '',
            content: item && item.content ? String(item.content) : ''
        };
    }

    function renderNews(news) {
        clearNode(newsContainer);

        if (news.length === 0) {
            renderStatusMessage('No news available at this time.');
            return;
        }

        const fragment = document.createDocumentFragment();
        news.forEach(item => fragment.appendChild(createNewsCard(item)));
        newsContainer.appendChild(fragment);
    }

    function createNewsCard(item) {
        const article = document.createElement('article');
        article.className = 'news-card';
        article.id = `news-${item.id}`;

        const date = document.createElement('div');
        date.className = 'news-date';
        date.textContent = formatDate(item.date);

        const title = document.createElement('h3');
        title.textContent = item.title;

        const preview = document.createElement('p');
        preview.className = 'news-preview';
        preview.textContent = getPreview(item.content);

        const fullContent = document.createElement('div');
        fullContent.className = 'news-content-full';

        const fullText = document.createElement('p');
        fullText.textContent = item.content;
        fullContent.appendChild(fullText);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary read-more-btn';
        button.textContent = 'Read More';
        button.setAttribute('aria-expanded', 'false');
        button.addEventListener('click', () => toggleNews(article, button));

        article.append(date, title, preview, fullContent, button);
        return article;
    }

    function toggleNews(card, button) {
        const isExpanded = card.classList.toggle('expanded');
        button.textContent = isExpanded ? 'Show Less' : 'Read More';
        button.setAttribute('aria-expanded', String(isExpanded));
    }

    function getPreview(content) {
        return content.length > NEWS_PREVIEW_LENGTH
            ? `${content.substring(0, NEWS_PREVIEW_LENGTH)}...`
            : content;
    }

    function renderStatusMessage(message, isError = false) {
        clearNode(newsContainer);

        const wrapper = document.createElement('div');
        wrapper.className = isError
            ? 'status-message status-message--error'
            : 'status-message';

        const text = document.createElement('p');
        text.textContent = message;

        wrapper.appendChild(text);
        newsContainer.appendChild(wrapper);
    }

    function clearNode(node) {
        while (node.firstChild) {
            node.removeChild(node.firstChild);
        }
    }

    function getDateValue(dateString) {
        const value = new Date(dateString).getTime();
        return Number.isNaN(value) ? 0 : value;
    }

    function formatDate(dateString) {
        const value = getDateValue(dateString);
        if (!value) return 'Date unavailable';

        const options = { year: 'numeric', month: 'long', day: 'numeric' };
        return new Date(value).toLocaleDateString('en-US', options);
    }

    fetchNews();
    setInterval(fetchNews, NEWS_REFRESH_MS);

    const observerOptions = {
        threshold: 0.1
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
            }
        });
    }, observerOptions);

    document.querySelectorAll('.fade-in-section').forEach(section => {
        observer.observe(section);
    });
});
