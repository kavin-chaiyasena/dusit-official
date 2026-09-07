document.addEventListener('DOMContentLoaded', () => {

    document.documentElement.classList.add('js-enabled');

    /*
     * ==========================================
     * DUSITCHINTANA LIVE STATUS
     * ==========================================
     */

    const statusContainer = document.getElementById('status-container');
    const refreshButton = document.getElementById('status-refresh');

    // Check every 30 seconds
    const STATUS_REFRESH_MS = 30 * 1000;

    // A status older than 5 minutes is considered stale
    const DEFAULT_STALE_AFTER_SECONDS = 5 * 60;

    // Allow small clock differences
    const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;

    /*
     * First try your real API.
     * If that fails, fall back to status.json.
     */
    const STATUS_ENDPOINTS = [
        '/api/public/status',
        'data/status.json'
    ];


    /*
     * ==========================================
     * START STATUS MONITOR
     * ==========================================
     */

    if (statusContainer) {

        fetchStatus();

        setInterval(
            fetchStatus,
            STATUS_REFRESH_MS
        );

    }


    /*
     * ==========================================
     * FETCH STATUS
     * ==========================================
     */

    async function fetchStatus() {

        setRefreshLoading(true);

        try {

            const rawStatus =
                await fetchJsonWithFallback(
                    STATUS_ENDPOINTS,
                    'status'
                );

            const status =
                normalizeStatus(
                    await applyLiveMonitoring(
                        rawStatus
                    )
                );

            renderStatus(status);

        }

        catch (error) {

            console.error(
                'Error loading live server status:',
                error
            );

            renderContainerMessage(
                statusContainer,
                'Live status is currently unavailable. Please check Discord for updates.',
                true
            );

        }

        finally {

            setRefreshLoading(false);

        }

    }


    /*
     * ==========================================
     * LIVE MONITORING PROBES
     * ==========================================
     */

    const MINECRAFT_ADDRESS = 'dusit.dyn.mk';
    const DISCORD_INVITE_CODE = '94epvq7u9U';

    const LIVE_SERVICE_DEFS = {

        'website': {
            async probe() {

                if (
                    !location ||
                    !location.origin ||
                    location.protocol !== 'https:'
                ) {
                    return { status: 'unknown', detail: 'Live website check is only run on the production origin.' };
                }

                try {

                    const response = await fetchLive(
                        new URL('api/health', location.origin).href,
                        { cache: 'no-store' }
                    );

                    return response.ok
                        ? { status: 'online', detail: 'Official website and backend are reachable.' }
                        : { status: 'unknown', detail: 'Website responded with an unexpected HTTP status.' };

                }

                catch {
                    return { status: 'unknown', detail: 'Website check came back inconclusive from this origin.' };
                }

            }
        },

        'minecraft-java': {
            async probe() {

                const result = await probeJson(
                    `https://api.mcsrvstat.us/3/${MINECRAFT_ADDRESS}`
                );

                if (!result) {
                    return { status: 'unknown', detail: 'Could not reach the public Minecraft check service.' };
                }

                if (!result.online) {
                    return { status: 'offline', detail: 'Minecraft Java server is not reachable right now.' };
                }

                const players =
                    result.players
                        ? `${result.players.online}/${result.players.max}`
                        : '-/-';

                return {
                    status: 'online',
                    detail: `Java online · ${players} players${result.version && result.version.name ? ` · ${result.version.name}` : ''}`
                };

            }
        },

        'minecraft-bedrock': {
            async probe() {

                const result = await probeJson(
                    `https://api.mcsrvstat.us/bedrock/3/${MINECRAFT_ADDRESS}`
                );

                if (!result) {
                    return { status: 'unknown', detail: 'Could not reach the public Bedrock check service.' };
                }

                if (!result.online) {
                    return { status: 'offline', detail: 'Minecraft Bedrock server is not reachable right now.' };
                }

                const players =
                    result.players
                        ? `${result.players.online}/${result.players.max}`
                        : '-/-';

                return {
                    status: 'online',
                    detail: `Bedrock online · ${players} players${result.gamemode ? ` · ${result.gamemode}` : ''}`
                };

            }
        },

        'discord-applications': {
            async probe() {

                try {

                    const response = await fetchLive(
                        `https://discord.com/api/v9/invites/${DISCORD_INVITE_CODE}`,
                        { cache: 'no-store' }
                    );

                    return response.ok
                        ? { status: 'open', detail: 'Discord invite is active; applications are being accepted.' }
                        : { status: 'degraded', detail: 'Discord invite could not be verified right now.' };

                }

                catch {
                    return { status: 'unknown', detail: 'Discord could not be checked from this network; see Discord directly.' };
                }

            }
        }

    };

    function fetchLive(url, options = {}) {

        const controller = new AbortController();
        const timer = setTimeout(
            () => controller.abort(),
            options.timeout || 6000
        );

        const { timeout, ...init } = options;
        init.signal = controller.signal;

        return fetch(url, init).finally(() => clearTimeout(timer));

    }

    async function probeJson(url) {

        try {

            const response = await fetchLive(
                url,
                {
                    cache: 'no-store',
                    headers: {
                        'Accept': 'application/json'
                    }
                }
            );

            return response.ok
                ? await response.json()
                : null;

        }

        catch {
            return null;
        }

    }

    async function applyLiveMonitoring(rawStatus) {

        if (
            !rawStatus ||
            !Array.isArray(rawStatus.services) ||
            location.protocol === 'file:'
        ) {
            return rawStatus;
        }

        const updated = {
            ...rawStatus,
            services: rawStatus.services.map(service => ({
                ...service
            }))
        };

        let conclusive = 0;

        updated.services = await Promise.all(
            updated.services.map(async (service) => {

                if (
                    service.source === 'server'
                ) {
                    conclusive += 1;
                    return service;
                }

                const definition = LIVE_SERVICE_DEFS[service.id];

                if (!definition) {
                    return service;
                }

                let live;

                try {

                    live = await definition.probe();

                }

                catch {
                    live = { status: 'unknown', detail: 'Live check is unavailable right now.' };
                }

                if (
                    live &&
                    live.status &&
                    live.status !== 'unknown'
                ) {
                    conclusive += 1;
                }

                return {
                    ...service,
                    status: live.status,
                    detail: live.detail
                };

            })
        );

        if (conclusive === 0) {
            return rawStatus;
        }

        updated.mode = 'live';
        updated.updated_at = new Date().toISOString();
        updated.stale_after_seconds = 60;
        updated.note = 'Live status is checked in your browser from public services every 30 seconds.';
        updated.summary = summarizeLiveStatus(updated.services);

        return updated;

    }

    function summarizeLiveStatus(services) {

        const statuses = services.map(service => service.status);

        if (
            statuses.length &&
            statuses.every(status => status === 'online' || status === 'open')
        ) {
            return 'All systems operational';
        }

        if (statuses.includes('offline') || statuses.includes('degraded')) {
            return 'Some services report problems';
        }

        return 'Some checks are unavailable';

    }


    /*
     * ==========================================
     * FETCH WITH FALLBACK
     * ==========================================
     */

    async function fetchJsonWithFallback(urls, label) {

        const errors = [];

        for (const url of urls) {

            try {

                const cacheBuster = Date.now();
                const separator = url.includes('?') ? '&' : '?';

                const response = await fetch(
                    url + separator + '_=' + cacheBuster,
                    {
                        cache: 'no-store',
                        headers: {
                            'Accept': 'application/json'
                        }
                    }
                );

                if (!response.ok) {

                    throw new Error(
                        `${url} returned ${response.status}`
                    );

                }

                return await response.json();

            }

            catch (error) {

                errors.push(error);

                console.warn(
                    `Failed to load ${label} from ${url}`,
                    error
                );

            }

        }

        throw new Error(
            `Failed to load ${label} from all configured sources`
        );

    }


    /*
     * ==========================================
     * NORMALIZE STATUS
     * ==========================================
     */

    function normalizeStatus(data) {

        const updatedAt =
            data && data.updated_at
                ? String(data.updated_at)
                : '';

        const configuredStaleAfter =
            Number(
                data && data.stale_after_seconds
            );

        const staleAfterSeconds =
            Number.isFinite(configuredStaleAfter) &&
            configuredStaleAfter >= 60

                ? configuredStaleAfter

                : DEFAULT_STALE_AFTER_SECONDS;


        const updatedAtValue =
            getDateValue(updatedAt);


        const snapshotAgeMs =
            Date.now() - updatedAtValue;


        const isStale =
            !updatedAtValue ||

            snapshotAgeMs <
                -MAX_FUTURE_CLOCK_SKEW_MS ||

            snapshotAgeMs >
                staleAfterSeconds * 1000;


        const services =
            data &&
            Array.isArray(data.services)

                ? data.services
                    .map(normalizeService)
                    .filter(service => service.label)

                : [];


        return {

            summary:
                data && data.summary
                    ? String(data.summary)
                    : 'Status unavailable',

            mode:
                data && data.mode
                    ? String(data.mode)
                    : 'manual_snapshot',

            updatedAt,

            isStale,

            note:
                data && data.note
                    ? String(data.note)
                    : '',

            services

        };

    }


    /*
     * ==========================================
     * NORMALIZE SERVICE
     * ==========================================
     */

    function normalizeService(service, index) {

        const id =
            service &&
            service.id !== undefined

                ? String(service.id)

                : String(index + 1);


        const status =
            service && service.status

                ? String(service.status)

                : 'unknown';


        return {

            id:
                id.replace(
                    /[^a-zA-Z0-9_-]/g,
                    '-'
                ),

            label:
                service && service.label
                    ? String(service.label)
                    : 'Unnamed service',

            status,

            statusKey:
                getStatusKey(status),

            detail:
                service && service.detail
                    ? String(service.detail)
                    : ''

        };

    }


    /*
     * ==========================================
     * RENDER STATUS
     * ==========================================
     */

    function renderStatus(status) {

        if (!statusContainer) {
            return;
        }

        clearNode(statusContainer);


        const fragment =
            document.createDocumentFragment();


        fragment.appendChild(
            createStatusSummary(status)
        );


        if (status.services.length === 0) {

            fragment.appendChild(
                createContainerMessage(
                    'No public status entries are available yet.'
                )
            );

        }

        else {

            status.services.forEach(service => {

                fragment.appendChild(
                    createServiceCard(
                        service,
                        status.isStale
                    )
                );

            });

        }


        if (status.note) {

            fragment.appendChild(
                createStatusNote(
                    status.note
                )
            );

        }


        statusContainer.appendChild(
            fragment
        );

    }


    /*
     * ==========================================
     * STATUS SUMMARY
     * ==========================================
     */

    function createStatusSummary(status) {

        const wrapper =
            document.createElement('div');

        wrapper.className =
            'status-summary';


        const content =
            document.createElement('div');


        const eyebrow =
            document.createElement('div');

        eyebrow.className =
            'timeline-date';


        if (status.mode === 'live') {

            eyebrow.textContent =
                '● Live Monitoring';

        }

        else if (
            status.mode === 'manual_snapshot'
        ) {

            eyebrow.textContent =
                'Manual Snapshot';

        }

        else {

            eyebrow.textContent =
                'Public Status';

        }


        const title =
            document.createElement('h3');


        if (status.isStale) {

            title.textContent =
                'Status needs review';

        }

        else {

            title.textContent =
                status.summary;

        }


        const text =
            document.createElement('p');


        if (
            status.mode === 'live' &&
            !status.isStale
        ) {

            text.textContent =
                'Live server monitoring is currently operational.';

        }

        else if (status.isStale) {

            text.textContent =
                'The latest monitoring data is stale. Current availability cannot be verified.';

        }

        else {

            text.textContent =
                'This public status snapshot may not represent current availability.';

        }


        content.append(
            eyebrow,
            title,
            text
        );


        const updated =
            document.createElement('div');

        updated.className =
            'status-updated';


        updated.textContent =
            status.updatedAt

                ? `Last checked ${formatDateTime(status.updatedAt)}${status.isStale ? ' — unverified' : ''}`

                : 'Update time unavailable';


        wrapper.append(
            content,
            updated
        );


        return wrapper;

    }


    /*
     * ==========================================
     * SERVICE CARD
     * ==========================================
     */

    function createServiceCard(
        service,
        isStale
    ) {

        const article =
            document.createElement('article');


        article.className =
            `service-card service-card--${
                isStale
                    ? 'stale'
                    : service.statusKey
            }`;


        article.id =
            `service-${service.id}`;


        const badge =
            document.createElement('div');

        badge.className =
            'status-badge';


        const dot =
            document.createElement('span');

        dot.className =
            'status-dot';

        dot.setAttribute(
            'aria-hidden',
            'true'
        );


        const label =
            document.createElement('span');


        if (isStale) {

            label.textContent =
                `Last reported: ${service.status}`;

        }

        else {

            label.textContent =
                service.status;

        }


        badge.append(
            dot,
            label
        );


        const title =
            document.createElement('h3');

        title.textContent =
            service.label;


        const detail =
            document.createElement('p');

        detail.className =
            'service-detail';


        detail.textContent =
            service.detail ||
            'No public detail is available for this service.';


        article.append(
            badge,
            title,
            detail
        );


        return article;

    }


    /*
     * ==========================================
     * STATUS NOTE
     * ==========================================
     */

    function createStatusNote(note) {

        const wrapper =
            document.createElement('div');

        wrapper.className =
            'status-note';


        const text =
            document.createElement('p');

        text.textContent =
            note;


        wrapper.appendChild(
            text
        );


        return wrapper;

    }


    /*
     * ==========================================
     * ERROR / MESSAGE
     * ==========================================
     */

    function renderContainerMessage(
        container,
        message,
        isError = false
    ) {

        if (!container) {
            return;
        }

        clearNode(container);

        container.appendChild(
            createContainerMessage(
                message,
                isError
            )
        );

    }


    function createContainerMessage(
        message,
        isError = false
    ) {

        const wrapper =
            document.createElement('div');


        wrapper.className =
            isError

                ? 'status-message status-message--error'

                : 'status-message';


        const text =
            document.createElement('p');

        text.textContent =
            message;


        wrapper.appendChild(
            text
        );


        return wrapper;

    }


    /*
     * ==========================================
     * REFRESH BUTTON
     * ==========================================
     */

    function setRefreshLoading(loading) {

        if (!refreshButton) {
            return;
        }


        if (loading) {

            refreshButton.disabled =
                true;

            refreshButton.classList.add(
                'is-loading'
            );

            refreshButton.textContent =
                'Checking...';

        }

        else {

            refreshButton.disabled =
                false;

            refreshButton.classList.remove(
                'is-loading'
            );

            refreshButton.textContent =
                '↻ Refresh';

        }

    }


    if (refreshButton) {

        refreshButton.addEventListener(
            'click',
            fetchStatus
        );

    }


    /*
     * ==========================================
     * DOM HELPERS
     * ==========================================
     */

    function clearNode(node) {

        if (!node) {
            return;
        }

        while (node.firstChild) {

            node.removeChild(
                node.firstChild
            );

        }

    }


    /*
     * ==========================================
     * DATE HELPERS
     * ==========================================
     */

    function getDateValue(dateString) {

        const value =
            new Date(dateString).getTime();


        return Number.isNaN(value)
            ? 0
            : value;

    }


    function formatDate(dateString) {

        const value =
            getDateValue(dateString);


        if (!value) {
            return 'Date unavailable';
        }


        const options = {

            year: 'numeric',

            month: 'long',

            day: 'numeric'

        };


        return new Date(value)
            .toLocaleDateString(
                'en-US',
                options
            );

    }


    function formatDateTime(dateString) {

        const value =
            getDateValue(dateString);


        if (!value) {
            return 'time unavailable';
        }


        const options = {

            year: 'numeric',

            month: 'short',

            day: 'numeric',

            hour: '2-digit',

            minute: '2-digit',

            second: '2-digit'

        };


        return new Date(value)
            .toLocaleString(
                'en-US',
                options
            );

    }


    /*
     * ==========================================
     * STATUS NORMALIZATION
     * ==========================================
     */

    function getStatusKey(status) {

        const normalized =
            String(status)
                .toLowerCase()
                .replace(
                    /[^a-z0-9_-]/g,
                    '-'
                );


        const allowed = [

            'online',

            'open',

            'degraded',

            'maintenance',

            'offline',

            'unknown'

        ];


        return allowed.includes(
            normalized
        )

            ? normalized

            : 'unknown';

    }


    /*
     * ==========================================
     * SCROLL ANIMATIONS
     * ==========================================
     */

    const prefersReducedMotion =
        window.matchMedia &&
        window.matchMedia(
            '(prefers-reduced-motion: reduce)'
        ).matches;


    if (
        'IntersectionObserver' in window &&
        !prefersReducedMotion
    ) {

        document.documentElement.classList.add(
            'motion-enabled'
        );


        const observer =
            new IntersectionObserver(
                (entries) => {

                    entries.forEach(entry => {

                        if (
                            entry.isIntersecting
                        ) {

                            entry.target.classList.add(
                                'is-visible'
                            );


                            observer.unobserve(
                                entry.target
                            );

                        }

                    });

                },
                {
                    threshold: 0.1
                }
            );


        document
            .querySelectorAll(
                '.fade-in-section'
            )
            .forEach(section => {

                observer.observe(
                    section
                );

            });

    }

});
