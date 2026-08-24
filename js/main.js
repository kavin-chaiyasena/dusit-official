document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add('js-enabled');

    const newsContainer = document.getElementById('news-container');
    const statusContainer = document.getElementById('status-container');
    const NEWS_REFRESH_MS = 5 * 60 * 1000;
    const STATUS_REFRESH_MS = 60 * 1000;
    const NEWS_PREVIEW_LENGTH = 100;
    const DEFAULT_STALE_AFTER_SECONDS = 24 * 60 * 60;
    const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
    const NEWS_ENDPOINTS = ['/api/public/news', 'data/news.json'];
    const STATUS_ENDPOINTS = ['/api/public/status', 'data/status.json'];

    if (newsContainer) {
        fetchNews();
        setInterval(fetchNews, NEWS_REFRESH_MS);
    }

    if (statusContainer) {
        fetchStatus();
        setInterval(fetchStatus, STATUS_REFRESH_MS);
    }

    async function fetchNews() {
        try {
            // Keep the current loading-state feel while the public data loads.
            await new Promise(resolve => setTimeout(resolve, 800));

            const rawNews = await fetchJsonWithFallback(NEWS_ENDPOINTS, 'news');
            if (!Array.isArray(rawNews)) throw new Error('News feed must be an array');

            const news = rawNews
                .map(normalizeNewsItem)
                .filter(item => item.title && item.content)
                .sort((a, b) => getDateValue(b.date) - getDateValue(a.date));

            renderNews(news);
        } catch (error) {
            console.error('Error loading news:', error);
            renderContainerMessage(newsContainer, 'Error loading news. Please try again later.', true);
        }
    }

    async function fetchStatus() {
        try {
            const rawStatus = await fetchJsonWithFallback(STATUS_ENDPOINTS, 'status');
            const status = normalizeStatus(rawStatus);

            renderStatus(status);
        } catch (error) {
            console.error('Error loading status:', error);
            renderContainerMessage(statusContainer, 'Status snapshot is unavailable. Please check Discord for updates.', true);
        }
    }

    async function fetchJsonWithFallback(urls, label) {
        const errors = [];

        for (const url of urls) {
            try {
                const response = await fetch(url, { cache: 'no-store' });
                if (!response.ok) throw new Error(`${url} returned ${response.status}`);
                return await response.json();
            } catch (error) {
                errors.push(error);
                console.warn(`Failed to load ${label} from ${url}`, error);
            }
        }

        throw new Error(`Failed to load ${label} from all configured sources: ${errors.length} errors`);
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

    function normalizeStatus(data) {
        const updatedAt = data && data.updated_at ? String(data.updated_at) : '';
        const configuredStaleAfter = Number(data && data.stale_after_seconds);
        const staleAfterSeconds = Number.isFinite(configuredStaleAfter) && configuredStaleAfter >= 60
            ? configuredStaleAfter
            : DEFAULT_STALE_AFTER_SECONDS;
        const updatedAtValue = getDateValue(updatedAt);
        const snapshotAgeMs = Date.now() - updatedAtValue;
        const isStale = !updatedAtValue
            || snapshotAgeMs < -MAX_FUTURE_CLOCK_SKEW_MS
            || snapshotAgeMs > staleAfterSeconds * 1000;
        const services = data && Array.isArray(data.services)
            ? data.services.map(normalizeService).filter(service => service.label)
            : [];

        return {
            summary: data && data.summary ? String(data.summary) : 'Status unavailable',
            mode: data && data.mode ? String(data.mode) : 'manual_snapshot',
            updatedAt,
            isStale,
            note: data && data.note ? String(data.note) : '',
            services
        };
    }

    function normalizeService(service, index) {
        const id = service && service.id !== undefined ? String(service.id) : String(index + 1);
        const status = service && service.status ? String(service.status) : 'unknown';

        return {
            id: id.replace(/[^a-zA-Z0-9_-]/g, '-'),
            label: service && service.label ? String(service.label) : 'Unnamed service',
            status,
            statusKey: getStatusKey(status),
            detail: service && service.detail ? String(service.detail) : ''
        };
    }

    function renderNews(news) {
        clearNode(newsContainer);

        if (news.length === 0) {
            renderContainerMessage(newsContainer, 'No news available at this time.');
            return;
        }

        const fragment = document.createDocumentFragment();
        news.forEach(item => fragment.appendChild(createNewsCard(item)));
        newsContainer.appendChild(fragment);
    }

    function renderStatus(status) {
        clearNode(statusContainer);

        const fragment = document.createDocumentFragment();
        fragment.appendChild(createStatusSummary(status));

        if (status.services.length === 0) {
            const message = createContainerMessage('No public status entries are available yet.');
            fragment.appendChild(message);
        } else {
            status.services.forEach(service => fragment.appendChild(createServiceCard(service, status.isStale)));
        }

        if (status.note) {
            fragment.appendChild(createStatusNote(status.note));
        }

        statusContainer.appendChild(fragment);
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

    function createStatusSummary(status) {
        const wrapper = document.createElement('div');
        wrapper.className = 'status-summary';

        const content = document.createElement('div');

        const eyebrow = document.createElement('div');
        eyebrow.className = 'timeline-date';
        eyebrow.textContent = status.mode === 'manual_snapshot'
            ? 'Manual Snapshot'
            : 'Public Status Snapshot';

        const title = document.createElement('h3');
        title.textContent = status.isStale
            ? 'Status snapshot needs review'
            : status.summary;

        const text = document.createElement('p');
        text.textContent = status.isStale
            ? 'This is not live monitoring. The latest published snapshot is older than its freshness window, so the service entries below are unverified.'
            : 'This public-safe snapshot was updated within its freshness window, but it is not a guarantee of current availability.';

        content.append(eyebrow, title, text);

        const updated = document.createElement('div');
        updated.className = 'status-updated';
        updated.textContent = status.updatedAt
            ? `Last published ${formatDateTime(status.updatedAt)}${status.isStale ? ' — unverified' : ''}`
            : 'Update time unavailable';

        wrapper.append(content, updated);
        return wrapper;
    }

    function createServiceCard(service, isStale) {
        const article = document.createElement('article');
        article.className = `service-card service-card--${isStale ? 'stale' : service.statusKey}`;
        article.id = `service-${service.id}`;

        const badge = document.createElement('div');
        badge.className = 'status-badge';

        const dot = document.createElement('span');
        dot.className = 'status-dot';
        dot.setAttribute('aria-hidden', 'true');

        const label = document.createElement('span');
        label.textContent = isStale
            ? `Last reported: ${service.status}`
            : service.status;

        badge.append(dot, label);

        const title = document.createElement('h3');
        title.textContent = service.label;

        const detail = document.createElement('p');
        detail.className = 'service-detail';
        detail.textContent = service.detail || 'No public detail is available for this service.';

        article.append(badge, title, detail);
        return article;
    }

    function createStatusNote(note) {
        const wrapper = document.createElement('div');
        wrapper.className = 'status-note';

        const text = document.createElement('p');
        text.textContent = note;

        wrapper.appendChild(text);
        return wrapper;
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

    function renderContainerMessage(container, message, isError = false) {
        if (!container) return;
        clearNode(container);
        container.appendChild(createContainerMessage(message, isError));
    }

    function createContainerMessage(message, isError = false) {
        const wrapper = document.createElement('div');
        wrapper.className = isError
            ? 'status-message status-message--error'
            : 'status-message';

        const text = document.createElement('p');
        text.textContent = message;

        wrapper.appendChild(text);
        return wrapper;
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

    function formatDateTime(dateString) {
        const value = getDateValue(dateString);
        if (!value) return 'time unavailable';

        const options = {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        };
        return new Date(value).toLocaleString('en-US', options);
    }

    function getStatusKey(status) {
        const normalized = String(status).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
        const allowed = ['online', 'open', 'degraded', 'maintenance', 'offline', 'unknown'];
        return allowed.includes(normalized) ? normalized : 'unknown';
    }

    const prefersReducedMotion = window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if ('IntersectionObserver' in window && !prefersReducedMotion) {
        document.documentElement.classList.add('motion-enabled');

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1 });

        document.querySelectorAll('.fade-in-section').forEach(section => {
            observer.observe(section);
        });
    }
});
