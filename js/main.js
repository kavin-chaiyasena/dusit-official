document.addEventListener('DOMContentLoaded', () => {
    const newsContainer = document.getElementById('news-container');

    async function fetchNews() {
        try {
            // Simulate network delay for loading state demonstration
            await new Promise(resolve => setTimeout(resolve, 800));

            const response = await fetch('data/news.json');
            if (!response.ok) throw new Error('Failed to fetch news');
            
            const news = await response.json();
            
            // Sort by date newest first
            news.sort((a, b) => new Date(b.date) - new Date(a.date));

            renderNews(news);
        } catch (error) {
            console.error('Error:', error);
            newsContainer.innerHTML = `
                <div style="grid-column: 1/-1; padding: var(--cds-spacing-07); border: 1px solid #fa4d56; background-color: #fff1f1;">
                    <p style="color: #da1e28; margin: 0;">Error loading news. Please try again later.</p>
                </div>
            `;
        }
    }

    function renderNews(news) {
        if (news.length === 0) {
            newsContainer.innerHTML = '<p>No news available at this time.</p>';
            return;
        }

        newsContainer.innerHTML = news.map(item => `
            <article class="news-card" id="news-${item.id}">
                <div class="news-date">${formatDate(item.date)}</div>
                <h3>${item.title}</h3>
                <p class="news-preview">${item.content.substring(0, 100)}${item.content.length > 100 ? '...' : ''}</p>
                <div class="news-content-full">
                    <p>${item.content}</p>
                </div>
                <button class="btn btn-secondary read-more-btn" 
                        style="margin-top: auto; padding: var(--cds-spacing-03) var(--cds-spacing-05); font-size: 0.75rem;"
                        onclick="toggleNews(${item.id})">
                    Read More
                </button>
            </article>
        `).join('');
    }

    function formatDate(dateString) {
        const options = { year: 'numeric', month: 'long', day: 'numeric' };
        return new Date(dateString).toLocaleDateString('en-US', options);
    }

    // Global toggle function
    window.toggleNews = (id) => {
        const card = document.getElementById(`news-${id}`);
        const btn = card.querySelector('.read-more-btn');
        const isExpanded = card.classList.toggle('expanded');
        
        btn.textContent = isExpanded ? 'Show Less' : 'Read More';
    };

    fetchNews();

    // Auto-refresh news every 5 minutes
    setInterval(fetchNews, 5 * 60 * 1000);

    // Intersection Observer for entrance animations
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
