/**
 * Knight Watts Auto Parts - Admin Dashboard
 * Main admin interface controller
 */

let supabaseClient = null;
let currentUser = null;
let currentUserProfile = null;
let currentRoute = 'dashboard';
let allProducts = []; // Store all products for filtering
let hasLandedOnRoleHome = false;

/**
 * Activate only on a deliberate tap/click — not when the user scrolls.
 * Tracks touch start position; cancels if the finger moves > ~10px or the page scrolls.
 * Does not activate on touchstart/pointerdown. Desktop mouse clicks still work via click.
 */
const DELIBERATE_TAP_MOVE_PX = 10;

function attachDeliberateActivate(el, callback) {
    let startX = 0;
    let startY = 0;
    let startScrollY = 0;
    let tracking = false;
    let movedOrScrolled = false;
    let touchActivated = false;

    const getScrollY = () =>
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;

    el.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        if (!t) return;
        tracking = true;
        movedOrScrolled = false;
        startX = t.clientX;
        startY = t.clientY;
        startScrollY = getScrollY();
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        const t = e.touches[0];
        if (!t) return;
        if (
            Math.abs(t.clientX - startX) > DELIBERATE_TAP_MOVE_PX ||
            Math.abs(t.clientY - startY) > DELIBERATE_TAP_MOVE_PX
        ) {
            movedOrScrolled = true;
        }
    }, { passive: true });

    el.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;

        const t = e.changedTouches[0];
        if (t) {
            if (
                Math.abs(t.clientX - startX) > DELIBERATE_TAP_MOVE_PX ||
                Math.abs(t.clientY - startY) > DELIBERATE_TAP_MOVE_PX
            ) {
                movedOrScrolled = true;
            }
        }
        // Ignore tiny rubber-band / subpixel scroll jitter; treat real list scroll as cancel
        if (Math.abs(getScrollY() - startScrollY) > DELIBERATE_TAP_MOVE_PX) {
            movedOrScrolled = true;
        }

        if (movedOrScrolled) return;

        // Prevent the synthetic click that would otherwise double-fire
        e.preventDefault();
        e.stopPropagation();
        touchActivated = true;
        callback(e);
        setTimeout(() => { touchActivated = false; }, 500);
    }, { passive: false });

    el.addEventListener('touchcancel', () => {
        tracking = false;
        movedOrScrolled = true;
    }, { passive: true });

    el.addEventListener('click', (e) => {
        if (touchActivated) return;
        callback(e);
    });
}

function hideAuthBoot() {
    const boot = document.getElementById('authBoot');
    if (boot) boot.style.display = 'none';
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    // Keep login + admin hidden while session resolves (avoids login flash on every reload)
    const loginScreen = document.getElementById('loginScreen');
    const adminPanel = document.getElementById('adminPanel');
    
    loginScreen.style.display = 'none';
    adminPanel.style.display = 'none';
    
    // Check if Supabase is configured
    if (!isConfigured()) {
        hideAuthBoot();
        loginScreen.style.display = 'flex';
        showError('Supabase not configured. Please update supabase/config.js with your project credentials.');
        return;
    }
    
    // Initialize Supabase client
    supabaseClient = initSupabase();
    
    if (!supabaseClient) {
        hideAuthBoot();
        loginScreen.style.display = 'flex';
        showError('Failed to initialize Supabase client. Please check the console for errors.');
        return;
    }
    
    // Check for existing session — do not show login until this completes
    try {
        const { data: { session }, error } = await supabaseClient.auth.getSession();
        
        if (error) throw error;
        
        if (session && session.user) {
            // User has active session - load profile and show admin panel
            await loadUserProfile(session.user);
        } else {
            // No session - show login screen
            hideAuthBoot();
            loginScreen.style.display = 'flex';
            setupPasskeyLogin();
        }
    } catch (error) {
        console.error('Auth initialization error:', error);
        hideAuthBoot();
        loginScreen.style.display = 'flex';
        setupPasskeyLogin();
    }
    
    // Set up auth listeners
    setupAuthListeners();
    
    // Set up event handlers
    setupEventHandlers();
    
    // Set up mobile menu
    setupMobileMenu();
    
    // Set up routing
    setupRouting();
    
    // Set up service worker update handling
    setupServiceWorkerUpdate();
});

function setupPasskeyLogin() {
    if (typeof wirePasskeyLoginUI !== 'function' || !supabaseClient) return;
    wirePasskeyLoginUI({
        supabase: supabaseClient,
        passkeyButtonId: 'loginPasskeyBtn',
        errorDivId: 'loginError',
        onSignedIn: async (data) => {
            // Don't call loadUserProfile here - the SIGNED_IN listener handles it
            // Calling it twice caused race conditions and duplicate showAdminPanel calls
            console.info('[Admin Auth] Passkey sign-in succeeded, waiting for SIGNED_IN event');
        }
    });
}

// Service Worker Update Handling — force new versions (stale admin.js omitted ceo/cfo/coo/cos)
// MUST stay in sync with CACHE_NAME in ../service-worker.js — a mismatch caused infinite ?sw= reloads.
const EXPECTED_SW_CACHE = 'knight-watts-v1.5.11-modern';

// Sign-out reason tracking — preserve error messages across SIGNED_OUT event
let pendingSignOutReason = null;

// Login grace period — block SW reload for 3s after SIGNED_IN to let passkey session persist
let lastSignInTimestamp = 0;
const LOGIN_GRACE_PERIOD_MS = 3000;
const SW_RELOAD_STORAGE_PREFIX = 'kw-admin-sw-reloaded:';
let swForceReloading = false;

function swReloadStorageKey(version) {
    return SW_RELOAD_STORAGE_PREFIX + (version || EXPECTED_SW_CACHE);
}

function alreadyReloadedForSwVersion(version) {
    try {
        return sessionStorage.getItem(swReloadStorageKey(version)) === '1';
    } catch (_) {
        return false;
    }
}

function markReloadedForSwVersion(version) {
    try {
        sessionStorage.setItem(swReloadStorageKey(version), '1');
    } catch (_) { /* private mode / blocked storage */ }
}

/**
 * Reload at most once per SW cache version (sessionStorage).
 * Prevents controllerchange + FORCE_RELOAD + cache-name-mismatch from looping forever.
 * 
 * CRITICAL: Delays reload for LOGIN_GRACE_PERIOD_MS after SIGNED_IN to let passkey
 * session persist to localStorage. Without this, reload happens mid-login and the
 * experimental passkey API hasn't written the session yet, so getSession() returns
 * null and user sees login screen (the "flash then kicked out" bug).
 */
function forceAppReload(reason, version) {
    const ver = version || EXPECTED_SW_CACHE;
    if (swForceReloading) return;
    if (alreadyReloadedForSwVersion(ver)) {
        console.info('[Admin] Skipping reload (already done for', ver + '):', reason);
        return;
    }
    
    // CRITICAL: Wait for passkey session to persist after SIGNED_IN
    const timeSinceSignIn = Date.now() - lastSignInTimestamp;
    if (lastSignInTimestamp > 0 && timeSinceSignIn < LOGIN_GRACE_PERIOD_MS) {
        const remaining = LOGIN_GRACE_PERIOD_MS - timeSinceSignIn;
        console.warn('[Admin] Delaying SW reload for', remaining + 'ms to let passkey session persist');
        setTimeout(() => forceAppReload(reason, version), remaining);
        return;
    }
    
    swForceReloading = true;
    markReloadedForSwVersion(ver);
    console.warn('[Admin] Forcing reload for', ver + ':', reason, '(sign-in', timeSinceSignIn + 'ms ago)');
    const url = new URL(window.location.href);
    url.searchParams.set('sw', Date.now().toString(36));
    window.location.replace(url.toString());
}

function setupServiceWorkerUpdate() {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type === 'FORCE_RELOAD') {
            forceAppReload(
                event.data.reason || 'FORCE_RELOAD',
                event.data.cacheName || EXPECTED_SW_CACHE
            );
        }
        if (event.data?.type === 'CACHE_NAME' && event.data.cacheName &&
            event.data.cacheName !== EXPECTED_SW_CACHE) {
            // Aim for the version this page expects — one attempt only
            forceAppReload('cache-name-mismatch', EXPECTED_SW_CACHE);
        }
    });

    // Scope = site root (custom domain / or /knight-watts-auto-parts/)
    const swUrl = new URL('../service-worker.js', window.location.href);
    const swScope = new URL('../', window.location.href);
    navigator.serviceWorker.register(swUrl.href, { scope: swScope.pathname }).then((registration) => {
        const activateWaiting = () => {
            if (registration.waiting) {
                registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
        };

        // If a waiting worker already exists, take it immediately
        activateWaiting();

        registration.addEventListener('updatefound', () => {
            const newWorker = registration.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
                if (newWorker.state === 'installed') {
                    if (navigator.serviceWorker.controller) {
                        // Auto-activate — don't wait for the banner click
                        newWorker.postMessage({ type: 'SKIP_WAITING' });
                        showUpdateNotification();
                    }
                }
            });
        });

        // Ask the active worker its cache name; mismatch → one reload for EXPECTED
        if (navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'GET_CACHE_NAME' });
        }

        // Check for updates on load and every 30s
        registration.update().catch(() => {});
        setInterval(() => registration.update().catch(() => {}), 30000);
    }).catch((err) => console.warn('SW register failed', err));

    // Handle controller change (when new SW takes over) — once per expected version
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        forceAppReload('controllerchange', EXPECTED_SW_CACHE);
    });
}

// Test / debug hook — reset in-page + session guards (used by headless reload-loop checks)
window.__kwAdminSwTest = {
    get expected() { return EXPECTED_SW_CACHE; },
    forceAppReload,
    resetGuard() {
        swForceReloading = false;
        try {
            Object.keys(sessionStorage)
                .filter((k) => k.startsWith(SW_RELOAD_STORAGE_PREFIX))
                .forEach((k) => sessionStorage.removeItem(k));
        } catch (_) { /* ignore */ }
    }
};

function showUpdateNotification() {
    const notification = document.getElementById('updateNotification');
    const updateBtn = document.getElementById('updateBtn');
    const dismissBtn = document.getElementById('dismissUpdateBtn');
    
    if (!notification) return;
    
    notification.style.display = 'block';
    
    updateBtn.onclick = () => {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.getRegistration().then(registration => {
                if (registration && registration.waiting) {
                    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
                }
            });
        }
    };
    
    dismissBtn.onclick = () => {
        notification.style.display = 'none';
    };
}

// Auth Functions
function setupAuthListeners() {
    // Login form
    document.getElementById('loginForm')?.addEventListener('submit', handleLogin);
    
    // Logout button
    document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
    
    // Listen for auth state changes (ignore INITIAL_SESSION / TOKEN_REFRESHED — no login flash)
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' && session?.user) {
            console.info('[Admin Auth] SIGNED_IN event, loading profile for:', session.user.email);
            lastSignInTimestamp = Date.now();
            await loadUserProfile(session.user);
        } else if (event === 'SIGNED_OUT') {
            console.warn('[Admin Auth] SIGNED_OUT event:', pendingSignOutReason || 'user logout');
            lastSignInTimestamp = 0;
            hasLandedOnRoleHome = false;
            showLoginScreen();
            
            // Preserve any pending error message set before signOut was called
            if (pendingSignOutReason) {
                const errorDiv = document.getElementById('loginError');
                if (errorDiv && errorDiv.textContent && errorDiv.style.display === 'block') {
                    // Error already visible, preserve it
                    console.info('[Admin Auth] Preserving sign-out error message:', errorDiv.textContent);
                }
                pendingSignOutReason = null; // Clear after SIGNED_OUT handled
            }
            
            setupPasskeyLogin();
        }
    });
}

async function handleLogin(e) {
    e.preventDefault();
    
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const errorDiv = document.getElementById('loginError');
    
    errorDiv.style.display = 'none';
    
    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email,
            password
        });
        
        if (error) throw error;
        
        // Success - loadUserProfile will be called by auth state change listener
    } catch (error) {
        errorDiv.textContent = error.message;
        errorDiv.style.display = 'block';
    }
}

async function handleLogout() {
    try {
        console.warn('[Admin Auth] Manual logout initiated');
        pendingSignOutReason = 'USER_LOGOUT';
        await supabaseClient.auth.signOut();
    } catch (error) {
        console.error('Logout error:', error);
        pendingSignOutReason = null;
    }
}

async function denyStaffAccess(message, reasonCode) {
    console.warn('[Admin Auth] Denying staff access:', reasonCode || 'UNKNOWN', '-', message);
    
    // Set reason BEFORE showing login or signing out
    pendingSignOutReason = reasonCode || 'ACCESS_DENIED';
    
    showLoginScreen();
    const errorDiv = document.getElementById('loginError');
    if (errorDiv) {
        errorDiv.textContent = message;
        errorDiv.style.display = 'block';
    } else {
        alert(message);
    }
    
    try {
        await supabaseClient.auth.signOut();
    } catch (error) {
        console.error('Sign-out after denied access failed:', error);
        pendingSignOutReason = null;
    }
}

async function loadUserProfile(user) {
    try {
        const { data: profile, error } = await supabaseClient
            .from('user_profiles')
            .select('*')
            .eq('id', user.id)
            .single();
        
        if (error) {
            if (error.code === 'PGRST116') {
                // Profile doesn't exist — customer or unset account; not staff
                await denyStaffAccess(
                    'This account is not authorized for the admin panel. You have been signed out.',
                    'NO_PROFILE_ROW'
                );
                return;
            }
            console.error('[Admin Auth] Profile load error:', error);
            throw error;
        }
        
        // Validate staff access — always union C-suite even if a stale roles.js loaded
        const fallbackStaff = ['owner', 'admin', 'ceo', 'cfo', 'coo', 'cos', 'hq_readonly', 'print_operator', 'chief_of_sales', 'sales_rep'];
        const fromRolesJs = (typeof STAFF_ROLES !== 'undefined' && Array.isArray(STAFF_ROLES)) ? STAFF_ROLES : [];
        const allowedRoles = Array.from(new Set([...fallbackStaff, ...fromRolesJs]));
        if (!allowedRoles.includes(profile.role)) {
            await denyStaffAccess(
                `Access denied for role "${profile.role}". This admin panel is for staff only. You have been signed out.`,
                'ROLE_NOT_ALLOWED'
            );
            return;
        }
        
        currentUser = user;
        currentUserProfile = profile;

        // Forced first-login / post-reset password change — block all admin pages
        if (profile.must_change_password) {
            console.warn('[Admin Auth] Password change required for user:', user.email);
            if (typeof removePasswordGates === 'function') removePasswordGates();
            if (typeof showMustChangePasswordScreen === 'function') {
                showMustChangePasswordScreen(profile);
                return;
            }
        }
        
        showAdminPanel();
    } catch (error) {
        console.error('Profile load error:', error);
        showError('Failed to load user profile: ' + error.message);
    }
}

function showLoginScreen() {
    hideAuthBoot();
    document.getElementById('loginScreen').style.display = 'flex';
    document.getElementById('adminPanel').style.display = 'none';
    if (typeof removePasswordGates === 'function') removePasswordGates();
    currentUser = null;
    currentUserProfile = null;
}

function showAdminPanel() {
    // Never show admin chrome while password change is required
    if (currentUserProfile?.must_change_password) {
        if (typeof showMustChangePasswordScreen === 'function') {
            showMustChangePasswordScreen(currentUserProfile);
        }
        return;
    }

    // Stop login Conditional UI so Security → Register passkey is not blocked by a pending get()
    if (typeof abortPasskeyConditionalUI === 'function') {
        abortPasskeyConditionalUI('show-admin-panel');
    }

    hideAuthBoot();
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('adminPanel').style.display = 'flex';
    
    // Update user info
    document.getElementById('userName').textContent = currentUserProfile.full_name || 'User';
    document.getElementById('userEmail').textContent = currentUserProfile.email;
    const roleLabel = typeof formatRoleLabel === 'function'
        ? formatRoleLabel(currentUserProfile.role)
        : currentUserProfile.role.toUpperCase();
    document.getElementById('userRole').textContent = roleLabel;
    
    // Role-based sidebar (RLS still enforces data jurisdiction)
    if (typeof updateRoleNavVisibility === 'function') {
        updateRoleNavVisibility();
    } else {
        const ownerOnly = document.querySelectorAll('.owner-only');
        ownerOnly.forEach(el => {
            el.style.display = ['owner', 'ceo'].includes(currentUserProfile.role) ? 'flex' : 'none';
        });
        if (typeof updateSalesNavVisibility === 'function') {
            updateSalesNavVisibility();
        }
    }

    // Land each role on its home desk once per session
    if (!hasLandedOnRoleHome && typeof getRoleHome === 'function') {
        hasLandedOnRoleHome = true;
        const home = getRoleHome(currentUserProfile.role);
        const hashRoute = window.location.hash.slice(2);
        if (!hashRoute || hashRoute === 'dashboard') {
            navigateToRoute(home, true);
            return;
        }
    }
}

// Mobile Menu Setup
function setupMobileMenu() {
    const menuToggle = document.getElementById('mobileMenuToggle');
    const sidebar = document.getElementById('adminSidebar');
    const overlay = document.getElementById('mobileOverlay');
    
    if (!menuToggle || !sidebar || !overlay) return;
    
    const closeMobileMenu = () => {
        menuToggle.classList.remove('active');
        sidebar.classList.remove('mobile-open');
        overlay.classList.remove('active');
        document.body.style.overflow = '';
    };
    
    const openMobileMenu = () => {
        menuToggle.classList.add('active');
        sidebar.classList.add('mobile-open');
        overlay.classList.add('active');
        document.body.style.overflow = 'hidden';
    };
    
    menuToggle.addEventListener('click', () => {
        if (sidebar.classList.contains('mobile-open')) {
            closeMobileMenu();
        } else {
            openMobileMenu();
        }
    });
    
    overlay.addEventListener('click', closeMobileMenu);
    
    // Close menu when nav item is clicked
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            if (window.innerWidth <= 968) {
                closeMobileMenu();
            }
        });
    });
    
    // Close menu on window resize if switching to desktop
    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (window.innerWidth > 968) {
                closeMobileMenu();
            }
        }, 250);
    });
    
    // Store for global access
    window.closeMobileMenu = closeMobileMenu;
}

// Routing Setup - Hash-based navigation
function setupRouting() {
    // Handle back button / popstate
    window.addEventListener('popstate', (e) => {
        const route = window.location.hash.slice(2) || 'dashboard'; // Remove #/ prefix
        navigateToRoute(route, false); // false = don't push history again
    });
    
    // Initial route on load
    const initialRoute = window.location.hash.slice(2) || 'dashboard';
    navigateToRoute(initialRoute, false);
}

// Navigate to a route
function navigateToRoute(route, pushHistory = true) {
    currentRoute = route;
    
    // Update URL hash
    if (pushHistory) {
        window.location.hash = '#/' + route;
    }
    
    // Update active nav item (finance/* → finance)
    const navRoute = route.split('?')[0];
    const navPage = navRoute.startsWith('finance') ? 'finance' : navRoute;
    document.querySelectorAll('.nav-item').forEach(item => {
        if (item.dataset.page === navPage) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
    
    // Update mobile back button visibility
    updateMobileBackButton(route);
    
    // Load the page
    loadPage(route);
    
    // Close mobile menu if open
    if (window.closeMobileMenu) {
        window.closeMobileMenu();
    }
}

// Update mobile back button
function updateMobileBackButton(route) {
    const header = document.querySelector('.admin-header');
    if (!header) return;
    
    // Remove existing back button
    const existingBack = header.querySelector('.mobile-back-btn');
    if (existingBack) existingBack.remove();
    
    // Add back button on mobile if not on dashboard
    if (window.innerWidth <= 968 && route !== 'dashboard') {
        const backBtn = document.createElement('button');
        backBtn.className = 'mobile-back-btn';
        backBtn.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
        `;
        backBtn.onclick = () => navigateToRoute('dashboard');
        header.insertBefore(backBtn, header.firstChild);
    }
}

// Navigation
function setupEventHandlers() {
    // Navigation - use routing instead of direct page load
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            navigateToRoute(page);
        });
    });
}

async function loadPage(page) {
    const contentArea = document.getElementById('contentArea');
    const routePath = String(page).split('?')[0];
    const navPage = routePath.startsWith('finance') ? 'finance' : routePath;
    
    // Update page title
    const titles = {
        dashboard: 'Dashboard',
        products: 'Products',
        orders: 'Orders',
        requests: 'Custom Requests',
        messages: 'Website Messages',
        printqueue: 'Print Queue',
        telemetry: 'Live Telemetry',
        deliveries: 'Delivery Schedule',
        analytics: 'Analytics & Evaluations',
        reports: 'Reports',
        finance: 'Finance',
        users: 'User Management',
        security: 'Security',
        'my-sales': 'My Sales',
        'sales-team': 'Sales Team',
        'sales-tasks': 'Sales Tasks',
        'commission-rules': 'Commission Rules',
        'sales-reps': 'Sales Reps'
    };
    
    document.getElementById('pageTitle').textContent = titles[navPage] || titles[page] || 'Dashboard';

    if (typeof unsubscribeSalesRealtime === 'function' &&
        !['my-sales', 'sales-team', 'sales-tasks'].includes(navPage)) {
        unsubscribeSalesRealtime();
    }

    if (typeof guardPageAccess === 'function' && !guardPageAccess(navPage)) {
        return;
    }
    
    // Load page content
    switch (navPage) {
        case 'dashboard':
            await loadDashboard();
            break;
        case 'products':
            await loadProducts();
            break;
        case 'orders':
            await loadOrders();
            break;
        case 'requests':
            await loadRequests();
            break;
        case 'messages':
            if (typeof window.loadMessagesPage === 'function') {
                await window.loadMessagesPage();
            } else {
                contentArea.innerHTML =
                    '<div class="empty-state"><h3>Messages module failed to load</h3></div>';
            }
            break;
        case 'printqueue':
            await loadPrintQueue();
            break;
        case 'telemetry':
            await loadTelemetryPage();
            break;
        case 'deliveries':
            await loadDeliveriesPage();
            break;
        case 'analytics':
            await loadAnalytics();
            break;
        case 'reports':
            await loadReports();
            break;
        case 'finance':
            try {
                if (typeof loadFinancePage === 'function') {
                    await loadFinancePage(page);
                } else {
                    contentArea.innerHTML =
                        '<div class="empty-state"><h3>Finance module failed to load</h3></div>';
                }
            } catch (finErr) {
                console.warn('Finance page unavailable', finErr);
                contentArea.innerHTML = `
                    <div class="empty-state">
                      <h3>Finance not set up yet</h3>
                      <p>The ledger schema has not been applied. Other admin pages still work as usual.</p>
                    </div>`;
            }
            break;
        case 'users':
            if (['owner', 'admin', 'ceo', 'cos'].includes(currentUserProfile.role)) {
                if (typeof window.loadUsers === 'function') {
                    await window.loadUsers();
                } else {
                    document.getElementById('contentArea').innerHTML =
                        '<div class="empty-state"><h3>Staff module failed to load</h3></div>';
                }
            }
            break;
        case 'security':
            if (typeof loadSecurityPasskeysPage === 'function') {
                await loadSecurityPasskeysPage();
            }
            break;
        case 'my-sales':
            await loadMySalesPage();
            break;
        case 'sales-team':
            await loadSalesTeamPage();
            break;
        case 'sales-tasks':
            await loadSalesTasksPage();
            break;
        case 'commission-rules':
            await loadCommissionRulesPage();
            break;
        case 'sales-reps':
            await loadSalesRepsPage();
            break;
    }
}

// Dashboard — role-tailored home screens (RLS still scopes the data)
async function loadDashboard() {
    if (typeof loadRoleDashboard === 'function') {
        await loadRoleDashboard();
        return;
    }

    const content = document.getElementById('contentArea');
    
    content.innerHTML = `
        <div class="stats-grid">
            <div class="stat-card">
                <div class="stat-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="9" cy="21" r="1"></circle>
                        <circle cx="20" cy="21" r="1"></circle>
                        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
                    </svg>
                </div>
                <div class="stat-value" id="totalOrders">-</div>
                <div class="stat-label">Total Orders</div>
            </div>
            
            <div class="stat-card">
                <div class="stat-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="12" y1="1" x2="12" y2="23"></line>
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
                    </svg>
                </div>
                <div class="stat-value" id="totalRevenue">-</div>
                <div class="stat-label">Total Revenue (KES)</div>
            </div>
            
            <div class="stat-card">
                <div class="stat-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                    </svg>
                </div>
                <div class="stat-value" id="pendingRequests">-</div>
                <div class="stat-label">Pending Requests</div>
            </div>
            
            <div class="stat-card">
                <div class="stat-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="6 9 6 2 18 2 18 9"></polyline>
                        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                        <rect x="6" y="14" width="12" height="8"></rect>
                    </svg>
                </div>
                <div class="stat-value" id="activePrintJobs">-</div>
                <div class="stat-label">Active Print Jobs</div>
            </div>
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>Recent Orders</h3>
                <button class="action-btn action-btn-primary" onclick="navigateToRoute('orders')">View All</button>
            </div>
            <div id="recentOrdersTable"></div>
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>Recent Custom Requests</h3>
                <button class="action-btn action-btn-primary" onclick="navigateToRoute('requests')">View All</button>
            </div>
            <div id="recentRequestsTable"></div>
        </div>
    `;
    
    await loadDashboardStats();
}

async function loadDashboardStats() {
    try {
        // Get total orders
        const { count: ordersCount } = await supabaseClient
            .from('orders')
            .select('*', { count: 'exact', head: true });
        
        document.getElementById('totalOrders').textContent = ordersCount || 0;
        
        // Get total revenue
        const { data: revenueData } = await supabaseClient
            .from('orders')
            .select('total_kes')
            .not('status', 'eq', 'cancelled');
        
        const totalRevenue = revenueData?.reduce((sum, order) => sum + parseFloat(order.total_kes || 0), 0) || 0;
        document.getElementById('totalRevenue').textContent = formatCurrency(totalRevenue);
        
        // Get pending requests
        const { count: requestsCount } = await supabaseClient
            .from('custom_part_requests')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pending');
        
        document.getElementById('pendingRequests').textContent = requestsCount || 0;
        
        // Get active print jobs
        const { count: printJobsCount } = await supabaseClient
            .from('print_jobs')
            .select('*', { count: 'exact', head: true })
            .in('status', ['queued', 'printing']);
        
        document.getElementById('activePrintJobs').textContent = printJobsCount || 0;
        
        // Load recent orders
        const { data: recentOrders } = await supabaseClient
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(5);
        
        renderRecentOrders(recentOrders);
        
        // Load recent requests
        const { data: recentRequests } = await supabaseClient
            .from('custom_part_requests')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(5);
        
        renderRecentRequests(recentRequests);
        
    } catch (error) {
        console.error('Dashboard stats error:', error);
    }
}

function renderRecentOrders(orders) {
    const container = document.getElementById('recentOrdersTable');
    
    if (!orders || orders.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>No orders yet</p></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Order #</th>
                    <th>Customer</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Date</th>
                </tr>
            </thead>
            <tbody>
                ${orders.map(order => `
                    <tr>
                        <td><strong>${order.order_number}</strong></td>
                        <td>${order.customer_name}</td>
                        <td>KES ${formatCurrency(order.total_kes)}</td>
                        <td><span class="status-badge ${order.status}">${order.status}</span></td>
                        <td>${formatDate(order.created_at)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

function renderRecentRequests(requests) {
    const container = document.getElementById('recentRequestsTable');
    
    if (!requests || requests.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>No requests yet</p></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Request #</th>
                    <th>Customer</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Date</th>
                </tr>
            </thead>
            <tbody>
                ${requests.map(req => `
                    <tr>
                        <td><strong>${req.request_number}</strong></td>
                        <td>${req.customer_name}</td>
                        <td>${req.request_type}</td>
                        <td><span class="status-badge ${req.status}">${req.status}</span></td>
                        <td>${formatDate(req.created_at)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

// Products Page
async function loadProducts() {
    const content = document.getElementById('contentArea');
    
    const canViewProducts = ['owner', 'admin', 'ceo', 'cfo', 'coo', 'sales_rep', 'chief_of_sales'].includes(currentUserProfile.role);
    if (!canViewProducts) {
        content.innerHTML = '<div class="empty-state"><h3>Access Denied</h3><p>You do not have permission to view this page.</p></div>';
        return;
    }
    const canManageProducts = ['owner', 'admin', 'ceo', 'coo'].includes(currentUserProfile.role);
    
    content.innerHTML = `
            <div class="search-filter-bar">
            <div class="search-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8"></circle>
                    <path d="m21 21-4.35-4.35"></path>
                </svg>
                <input type="text" placeholder="Search products, filaments, material…" id="productSearch">
            </div>
            <select id="productKindFilter" class="filter-select" style="max-width: 160px;" title="Filter by product type">
                <option value="">All types</option>
                <option value="auto_part">Auto Parts</option>
                <option value="filament">Filaments</option>
            </select>
            ${canManageProducts ? '<button class="btn btn-primary" id="addProductBtn">Add Product</button>' : ''}
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>All Products</h3>
            </div>
            <div id="productsTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                    <p style="margin-top: 16px; color: var(--text-muted);">Loading products...</p>
                </div>
            </div>
        </div>
    `;
    
    // Load products first
    await refreshProductsTable();
    
    // Attach event listener for Add Product button (after products are loaded)
    const addBtn = document.getElementById('addProductBtn');
    if (addBtn) {
        attachDeliberateActivate(addBtn, (e) => {
            e.preventDefault();
            e.stopPropagation();
            console.log('[Admin] Add Product button activated');
            openAddProductModal();
        });
    }
    
    // Attach search + type filter
    const searchInput = document.getElementById('productSearch');
    const kindFilter = document.getElementById('productKindFilter');
    const runProductFilter = () => {
        filterProducts(searchInput ? searchInput.value : '', kindFilter ? kindFilter.value : '');
    };
    if (searchInput) {
        searchInput.addEventListener('input', runProductFilter);
    }
    if (kindFilter) {
        kindFilter.addEventListener('change', runProductFilter);
    }
}

async function refreshProductsTable() {
    try {
        const { data: products, error } = await supabaseClient
            .from('products')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        allProducts = products || [];
        renderProductsTable(allProducts);
    } catch (error) {
        console.error('Load products error:', error);
        showError('Failed to load products');
    }
}

function filterProducts(searchTerm, kindFilter) {
    const term = (searchTerm || '').toLowerCase().trim();
    const kind = kindFilter || '';
    
    const filtered = allProducts.filter(product => {
        if (kind && (product.product_kind || 'auto_part') !== kind) {
            return false;
        }
        if (!term) return true;
        return (
            product.name?.toLowerCase().includes(term) ||
            product.category?.toLowerCase().includes(term) ||
            product.location?.toLowerCase().includes(term) ||
            product.sku?.toLowerCase().includes(term) ||
            product.manufacturer?.toLowerCase().includes(term) ||
            product.product_kind?.toLowerCase().includes(term) ||
            product.filament_material?.toLowerCase().includes(term) ||
            product.filament_colour?.toLowerCase().includes(term)
        );
    });
    
    renderProductsTable(filtered);
}

function renderProductsTable(products) {
    const container = document.getElementById('productsTable');
    
    if (!products || products.length === 0) {
        container.innerHTML = '<div class="empty-state"><h3>No Products</h3><p>Add your first product to get started.</p></div>';
        return;
    }
    
    // Check if mobile
    const isMobile = window.innerWidth <= 968;
    
    if (isMobile) {
        // Render as mobile cards
        const html = `
            <div class="products-mobile-grid">
                ${products.map(product => {
                    const imageUrl = product.primary_image_path ? 
                        getProductImageUrl(product.primary_image_path) : null;
                    return `
                    <div class="product-card" data-product-id="${product.id}">
                        <div class="product-card-image">
                            ${imageUrl ? 
                                `<img src="${imageUrl}" alt="${product.name}">` : 
                                '<div class="product-card-placeholder">📦</div>'
                            }
                        </div>
                        <div class="product-card-content">
                            <h4>${product.name}</h4>
                            <div class="product-card-meta">
                                <span class="product-card-category">${product.product_kind === 'filament' ? 'Filament · ' : ''}${product.category}${product.product_kind === 'filament' && product.filament_material ? ' · ' + product.filament_material : ''}</span>
                                <span class="product-card-location">📍 ${product.location}</span>
                            </div>
                            <div class="product-card-price">KES ${formatCurrency(product.price_kes)}</div>
                            <div class="product-card-stock">
                                Stock: <strong>${product.stock_quantity}</strong>
                                ${product.stock_quantity <= (product.low_stock_threshold || 5) ? '<span style="color: var(--warning);">⚠️ Low</span>' : ''}
                            </div>
                            <div class="product-card-status">
                                <span class="status-badge ${product.is_active ? 'completed' : 'cancelled'}">${product.is_active ? 'Active' : 'Inactive'}</span>
                            </div>
                        </div>
                    </div>
                `;
                }).join('')}
            </div>
        `;
        container.innerHTML = html;
        
        // Deliberate tap/click only — ignore scroll gestures (iOS Safari / PWA)
        document.querySelectorAll('.product-card').forEach(card => {
            attachDeliberateActivate(card, () => {
                const productId = card.dataset.productId;
                console.log('[Admin] Product card activated:', productId);
                editProduct(productId);
            });
        });
    } else {
        // Render as desktop table
        const html = `
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Image</th>
                        <th>Name</th>
                        <th>Category</th>
                        <th>Price (KES)</th>
                        <th>Stock</th>
                        <th>Location</th>
                        <th>Status</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${products.map(product => {
                        const imageUrl = product.primary_image_path ? 
                            getProductImageUrl(product.primary_image_path) : null;
                        return `
                        <tr>
                            <td>
                                ${imageUrl ? 
                                    `<img src="${imageUrl}" alt="${product.name}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 4px; border: 1px solid var(--border-color);">` : 
                                    '<div style="width: 60px; height: 60px; background: var(--surface-color); border-radius: 4px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); font-size: 24px;">📦</div>'
                                }
                            </td>
                            <td><strong>${product.name}</strong>${product.product_kind === 'filament' ? ' <span class="status-badge completed" style="font-size: 10px;">Filament</span>' : ''}</td>
                            <td>${product.product_kind === 'filament' && product.filament_material ? `${product.filament_material} · ${product.category}` : product.category}</td>
                            <td>KES ${formatCurrency(product.price_kes)}</td>
                            <td>
                                ${product.stock_quantity}
                                ${product.stock_quantity <= (product.low_stock_threshold || 5) ? '<span style="color: var(--warning);">⚠️</span>' : ''}
                            </td>
                            <td>${product.location}</td>
                            <td><span class="status-badge ${product.is_active ? 'completed' : 'cancelled'}">${product.is_active ? 'Active' : 'Inactive'}</span></td>
                            <td>
                                <button class="action-btn action-btn-secondary" data-edit-id="${product.id}">Edit</button>
                            </td>
                        </tr>
                    `;
                    }).join('')}
                </tbody>
            </table>
        `;
        container.innerHTML = html;
        
        // Attach click handlers to edit buttons
        document.querySelectorAll('[data-edit-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                const productId = btn.dataset.editId;
                editProduct(productId);
            });
        });
    }
}

function getProductImageUrl(imagePath) {
    if (!imagePath) return null;
    const { url } = supabaseClient.storage
        .from('products')
        .getPublicUrl(imagePath);
    return url;
}

// Orders Page
async function loadOrders() {
    const content = document.getElementById('contentArea');
    
    if (!['owner', 'admin', 'ceo', 'cfo', 'coo', 'cos', 'chief_of_sales', 'sales_rep'].includes(currentUserProfile.role)) {
        content.innerHTML = '<div class="empty-state"><h3>Access Denied</h3></div>';
        return;
    }
    
    content.innerHTML = `
        <div class="search-filter-bar">
            <div class="search-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8"></circle>
                    <path d="m21 21-4.35-4.35"></path>
                </svg>
                <input type="text" placeholder="Search orders..." id="orderSearch">
            </div>
            <select class="filter-select" id="orderStatusFilter">
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="processing">Processing</option>
                <option value="confirmed">Confirmed</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
            </select>
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>All Orders</h3>
            </div>
            <div id="ordersTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        </div>
    `;
    
    await refreshOrdersTable();
}

async function refreshOrdersTable() {
    try {
        const { data: orders, error } = await supabaseClient
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        renderOrdersTable(orders);
    } catch (error) {
        console.error('Load orders error:', error);
    }
}

function renderOrdersTable(orders) {
    const container = document.getElementById('ordersTable');
    
    if (!orders || orders.length === 0) {
        container.innerHTML = '<div class="empty-state"><h3>No Orders</h3></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Order #</th>
                    <th>Customer</th>
                    <th>Contact</th>
                    <th>Total (KES)</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${orders.map(order => `
                    <tr>
                        <td><strong>${order.order_number}</strong></td>
                        <td>${order.customer_name}</td>
                        <td>${order.customer_phone}<br><small>${order.customer_email}</small></td>
                        <td>KES ${formatCurrency(order.total_kes)}</td>
                        <td><span class="status-badge ${order.status}">${order.status}</span></td>
                        <td>${formatDate(order.created_at)}</td>
                        <td>
                            <button class="action-btn action-btn-secondary" onclick="viewOrder('${order.id}')">View</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

// Custom Requests Page
async function loadRequests() {
    const content = document.getElementById('contentArea');
    
    if (!['owner', 'admin', 'ceo', 'coo'].includes(currentUserProfile.role)) {
        content.innerHTML = '<div class="empty-state"><h3>Access Denied</h3></div>';
        return;
    }
    
    content.innerHTML = `
        <div class="search-filter-bar">
            <div class="search-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="11" cy="11" r="8"></circle>
                    <path d="m21 21-4.35-4.35"></path>
                </svg>
                <input type="text" placeholder="Search requests..." id="requestSearch">
            </div>
            <select class="filter-select" id="requestStatusFilter">
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="reviewing">Reviewing</option>
                <option value="quoted">Quoted</option>
                <option value="approved">Approved</option>
                <option value="completed">Completed</option>
            </select>
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>Custom Part Requests</h3>
            </div>
            <div id="requestsTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        </div>
    `;
    
    await refreshRequestsTable();
}

async function refreshRequestsTable() {
    try {
        const { data: requests, error } = await supabaseClient
            .from('custom_part_requests')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        renderRequestsTable(requests);
    } catch (error) {
        console.error('Load requests error:', error);
    }
}

function renderRequestsTable(requests) {
    const container = document.getElementById('requestsTable');
    
    if (!requests || requests.length === 0) {
        container.innerHTML = '<div class="empty-state"><h3>No Requests</h3></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Request #</th>
                    <th>Customer</th>
                    <th>Part</th>
                    <th>Type</th>
                    <th>3D Print</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${requests.map(req => `
                    <tr>
                        <td><strong>${req.request_number}</strong></td>
                        <td>${req.customer_name}<br><small>${req.customer_phone}</small></td>
                        <td>${req.part_name}</td>
                        <td>${req.request_type}</td>
                        <td>${req.is_3d_print ? '✓ Yes' : '- No'}</td>
                        <td><span class="status-badge ${req.status}">${req.status}</span></td>
                        <td>${formatDate(req.created_at)}</td>
                        <td>
                            <button class="action-btn action-btn-secondary" onclick="viewRequest('${req.id}')">View</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

// Print Queue Page
async function loadPrintQueue() {
    const content = document.getElementById('contentArea');
    
    if (!['owner', 'admin', 'ceo', 'coo', 'print_operator'].includes(currentUserProfile.role)) {
        content.innerHTML = '<div class="empty-state"><h3>Access Denied</h3></div>';
        return;
    }
    
    content.innerHTML = `
        <div class="stats-grid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); margin-bottom: 32px;">
            <div class="stat-card">
                <div class="stat-value" id="queuedJobs">-</div>
                <div class="stat-label">Queued Jobs</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" id="printingJobs">-</div>
                <div class="stat-label">Currently Printing</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" id="idlePrinters">-</div>
                <div class="stat-label">Idle Printers</div>
            </div>
        </div>
        
        <div id="printJobsList">
            <div style="padding: 40px; text-align: center;">
                <div class="loading-spinner"></div>
            </div>
        </div>
    `;
    
    await refreshPrintQueue();
}

async function refreshPrintQueue() {
    try {
        // Get print jobs
        const { data: printJobs, error: jobsError } = await supabaseClient
            .from('print_jobs')
            .select('*, assigned_printer:printers(*)')
            .in('status', ['pending_approval', 'approved', 'queued', 'printing'])
            .order('priority', { ascending: false })
            .order('created_at', { ascending: true });
        
        if (jobsError) throw jobsError;
        
        // Get printer stats
        const { data: printers } = await supabaseClient
            .from('printers')
            .select('status')
            .eq('is_active', true);
        
        // Update stats
        const queued = printJobs.filter(j => j.status === 'queued').length;
        const printing = printJobs.filter(j => j.status === 'printing').length;
        const idle = printers?.filter(p => p.status === 'idle').length || 0;
        
        document.getElementById('queuedJobs').textContent = queued;
        document.getElementById('printingJobs').textContent = printing;
        document.getElementById('idlePrinters').textContent = idle;
        
        renderPrintJobs(printJobs);
    } catch (error) {
        console.error('Load print queue error:', error);
    }
}

function renderPrintJobs(jobs) {
    const container = document.getElementById('printJobsList');
    
    if (!jobs || jobs.length === 0) {
        container.innerHTML = '<div class="empty-state"><h3>No Active Print Jobs</h3><p>The print queue is empty.</p></div>';
        return;
    }
    
    const html = jobs.map(job => `
        <div class="print-job-card">
            <div class="print-job-header">
                <div class="print-job-info">
                    <div class="print-job-title">${job.part_name}</div>
                    <div style="color: var(--text-muted); font-size: 14px;">${job.job_number}</div>
                    <div class="print-job-meta">
                        <span>Material: <strong>${job.required_material}</strong></span>
                        <span>Quantity: <strong>${job.quantity}</strong></span>
                        ${job.estimated_print_time_minutes ? `<span>Est. Time: <strong>${Math.round(job.estimated_print_time_minutes / 60)}h ${job.estimated_print_time_minutes % 60}m</strong></span>` : ''}
                        ${job.assigned_printer ? `<span>Printer: <strong>${job.assigned_printer.name}</strong></span>` : '<span style="color: var(--warning);">No printer assigned</span>'}
                    </div>
                </div>
                <div>
                    <span class="status-badge ${job.status}">${job.status.replace('_', ' ')}</span>
                    <div style="margin-top: 8px; font-size: 13px; color: var(--text-muted);">
                        Priority: ${job.priority}
                    </div>
                </div>
            </div>
            
            <div class="print-job-actions">
                ${job.status === 'pending_approval' && ['owner', 'admin', 'ceo', 'coo'].includes(currentUserProfile.role) ? `
                    <button class="action-btn action-btn-primary" onclick="approvePrintJob('${job.id}')">Approve</button>
                ` : ''}
                ${job.status === 'queued' && !job.bed_clear_confirmed ? `
                    <button class="action-btn action-btn-primary" onclick="confirmBedClear('${job.id}')">✓ Confirm Bed Clear & Start</button>
                ` : ''}
                ${job.status === 'printing' ? `
                    <button class="action-btn action-btn-primary" onclick="markJobComplete('${job.id}')">Mark Complete</button>
                    <button class="action-btn action-btn-danger" onclick="markJobFailed('${job.id}')">Mark Failed</button>
                ` : ''}
            </div>
        </div>
    `).join('');
    
    container.innerHTML = html;
}

// Analytics Page
async function loadAnalytics() {
    const content = document.getElementById('contentArea');
    
    content.innerHTML = `
        <div class="stats-grid">
            <div class="stat-card">
                <div class="stat-value" id="totalViews">-</div>
                <div class="stat-label">Total Page Views</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" id="uniqueVisitors">-</div>
                <div class="stat-label">Unique Visitors</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" id="totalSales">-</div>
                <div class="stat-label">Total Sales (KES)</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" id="conversionRate">-</div>
                <div class="stat-label">Conversion Rate</div>
            </div>
        </div>
        
        <div class="table-container">
            <div class="table-header">
                <h3>Top Viewed Products</h3>
            </div>
            <div id="topProductsTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        </div>
        
        <div class="table-container" style="margin-top: 24px;">
            <div class="table-header">
                <h3>Recent Site Events</h3>
            </div>
            <div id="recentEventsTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        </div>
    `;
    
    await loadAnalyticsData();
}

async function loadAnalyticsData() {
    try {
        // Get total views
        const { count: viewsCount } = await supabaseClient
            .from('site_events')
            .select('*', { count: 'exact', head: true })
            .eq('event_type', 'page_view');
        
        document.getElementById('totalViews').textContent = viewsCount || 0;
        
        // Get unique visitors
        const { data: sessionsData } = await supabaseClient
            .from('site_events')
            .select('session_id')
            .eq('event_type', 'page_view');
        
        const uniqueSessions = new Set(sessionsData?.map(e => e.session_id) || []);
        document.getElementById('uniqueVisitors').textContent = uniqueSessions.size;
        
        // Get total sales
        const { data: salesData } = await supabaseClient
            .from('orders')
            .select('total_kes')
            .in('status', ['confirmed', 'completed']);
        
        const totalSales = salesData?.reduce((sum, o) => sum + parseFloat(o.total_kes || 0), 0) || 0;
        document.getElementById('totalSales').textContent = formatCurrency(totalSales);
        
        // Calculate conversion rate (orders / unique visitors)
        const { count: ordersCount } = await supabaseClient
            .from('orders')
            .select('*', { count: 'exact', head: true });
        
        const conversionRate = uniqueSessions.size > 0 ? ((ordersCount / uniqueSessions.size) * 100).toFixed(2) : 0;
        document.getElementById('conversionRate').textContent = conversionRate + '%';
        
        // Get top products
        const { data: productViews } = await supabaseClient
            .from('site_events')
            .select('product_id')
            .eq('event_type', 'product_view')
            .not('product_id', 'is', null);
        
        // Count views per product
        const viewCounts = {};
        productViews?.forEach(event => {
            viewCounts[event.product_id] = (viewCounts[event.product_id] || 0) + 1;
        });
        
        // Get product details
        const topProductIds = Object.entries(viewCounts)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 10)
            .map(([id]) => id);
        
        if (topProductIds.length > 0) {
            const { data: products } = await supabaseClient
                .from('products')
                .select('id, name, category, price_kes')
                .in('id', topProductIds);
            
            const topProducts = products?.map(p => ({
                ...p,
                views: viewCounts[p.id]
            })).sort((a, b) => b.views - a.views);
            
            renderTopProducts(topProducts);
        } else {
            document.getElementById('topProductsTable').innerHTML = '<div class="empty-state"><p>No product views yet</p></div>';
        }
        
        // Get recent events
        const { data: recentEvents } = await supabaseClient
            .from('site_events')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(20);
        
        renderRecentEvents(recentEvents);
        
    } catch (error) {
        console.error('Analytics error:', error);
    }
}

function renderTopProducts(products) {
    const container = document.getElementById('topProductsTable');
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Rank</th>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Price (KES)</th>
                    <th>Views</th>
                </tr>
            </thead>
            <tbody>
                ${products.map((product, i) => `
                    <tr>
                        <td><strong>#${i + 1}</strong></td>
                        <td>${product.name}</td>
                        <td>${product.category}</td>
                        <td>KES ${formatCurrency(product.price_kes)}</td>
                        <td><strong>${product.views}</strong></td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

function renderRecentEvents(events) {
    const container = document.getElementById('recentEventsTable');
    
    if (!events || events.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>No events yet</p></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Event Type</th>
                    <th>Page URL</th>
                    <th>Session ID</th>
                    <th>Timestamp</th>
                </tr>
            </thead>
            <tbody>
                ${events.map(event => `
                    <tr>
                        <td><span class="status-badge">${event.event_type}</span></td>
                        <td><small>${event.page_url || '-'}</small></td>
                        <td><small>${event.session_id?.substring(0, 8) || '-'}</small></td>
                        <td>${formatDate(event.created_at)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

// Reports Page
async function loadReports() {
    const content = document.getElementById('contentArea');
    
    content.innerHTML = `
        <div class="table-container">
            <div class="table-header">
                <h3>Daily Summary Reports</h3>
                <button class="btn btn-primary" onclick="generateDailyReport()">Generate Today's Report</button>
            </div>
            <div id="reportsTable">
                <div style="padding: 40px; text-align: center;">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        </div>
    `;
    
    await refreshReports();
}

async function refreshReports() {
    try {
        const { data: reports, error } = await supabaseClient
            .from('reports')
            .select('*')
            .eq('report_type', 'daily_summary')
            .order('report_date', { ascending: false })
            .limit(30);
        
        if (error) throw error;
        
        renderReportsTable(reports);
    } catch (error) {
        console.error('Load reports error:', error);
    }
}

function renderReportsTable(reports) {
    const container = document.getElementById('reportsTable');
    
    if (!reports || reports.length === 0) {
        container.innerHTML = '<div class="empty-state"><h3>No Reports</h3><p>Generate your first daily report.</p></div>';
        return;
    }
    
    const html = `
        <table class="data-table">
            <thead>
                <tr>
                    <th>Date</th>
                    <th>Orders</th>
                    <th>Revenue (KES)</th>
                    <th>Requests</th>
                    <th>Generated</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${reports.map(report => `
                    <tr>
                        <td><strong>${formatDate(report.report_date)}</strong></td>
                        <td>${report.data.total_orders || 0}</td>
                        <td>KES ${formatCurrency(report.data.total_revenue || 0)}</td>
                        <td>${report.data.total_requests || 0}</td>
                        <td>${formatDate(report.created_at)}</td>
                        <td>
                            <button class="action-btn action-btn-secondary" onclick="viewReport('${report.id}')">View Details</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    
    container.innerHTML = html;
}

// User Management — implemented in staff.js (Add Staff, reset, disable, password gate)

// Helper Functions
function formatCurrency(amount) {
    return parseFloat(amount || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Null-safe; accepts Date, ISO string, or timestamp. (deliveries.js must not overwrite this.) */
function formatDate(value) {
    if (value == null || value === '') return '—';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' });
}
window.formatDate = formatDate;

function showError(message) {
    // Simple error display - could be improved with toast notifications
    alert('Error: ' + message);
}

function showSuccess(message) {
    // Simple success display - could be improved with toast notifications
    alert('Success: ' + message);
}

// Product Management Functions
let currentEditingProductId = null;
let selectedImageFile = null;
let selected3DModelFile = null;
let selectedIOSModelFile = null;

function openAddProductModal() {
    currentEditingProductId = null;
    selectedImageFile = null;
    selected3DModelFile = null;
    selectedIOSModelFile = null;
    
    const modalHTML = `
        <div id="productModal" class="modal-overlay" onclick="closeModalOnOutsideClick(event)">
            <div class="modal-content" style="max-width: 700px;">
                <div class="modal-header">
                    <h2>Add New Product</h2>
                    <button onclick="closeProductModal()" class="modal-close">&times;</button>
                </div>
                <form id="productForm" onsubmit="saveProduct(event)">
                    <div class="modal-body">
                        <div class="form-group">
                            <label>Product Name *</label>
                            <input type="text" id="productName" required>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label>Product Type *</label>
                                <select id="productKind" required onchange="toggleFilamentSection()">
                                    <option value="auto_part" selected>Auto Part</option>
                                    <option value="filament">3D Filament</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>Location *</label>
                                <input type="text" id="productLocation" placeholder="e.g., Embu, Garissa" required>
                            </div>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label>Category *</label>
                                <input type="text" id="productCategory" placeholder="e.g., Brake Pads, Filters" required>
                            </div>
                            <div class="form-group">
                                <label>Brand / Manufacturer</label>
                                <input type="text" id="productManufacturer" placeholder="e.g., Bosch, eSUN, Polymaker">
                            </div>
                        </div>
                        
                        <div id="filamentSection" style="display: none; border-left: 3px solid var(--primary-color); padding-left: 16px; margin: 8px 0 16px;">
                            <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 12px;">Filament specs (required for filament products)</p>
                            <div class="form-row">
                                <div class="form-group">
                                    <label>Material *</label>
                                    <select id="filamentMaterial">
                                        <option value="">Select material</option>
                                        <option value="PLA">PLA</option>
                                        <option value="PETG">PETG</option>
                                        <option value="ABS">ABS</option>
                                        <option value="TPU">TPU</option>
                                        <option value="ASA">ASA</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label>Diameter (mm) *</label>
                                    <select id="filamentDiameter">
                                        <option value="">Select diameter</option>
                                        <option value="1.75">1.75 mm</option>
                                        <option value="2.85">2.85 mm</option>
                                    </select>
                                </div>
                            </div>
                            <div class="form-row">
                                <div class="form-group">
                                    <label>Colour *</label>
                                    <input type="text" id="filamentColour" placeholder="e.g., Black, White, Red">
                                </div>
                                <div class="form-group">
                                    <label>Spool weight (g) *</label>
                                    <input type="number" id="filamentSpoolWeight" min="1" step="1" placeholder="e.g., 1000 for 1 kg">
                                </div>
                            </div>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label>Price (KES) *</label>
                                <input type="number" id="productPrice" step="0.01" min="0" required>
                            </div>
                            <div class="form-group">
                                <label>Stock Quantity *</label>
                                <input type="number" id="productStock" min="0" required>
                            </div>
                        </div>
                        
                        <div class="form-group">
                            <label>Description</label>
                            <textarea id="productDescription" rows="3" placeholder="Product description..."></textarea>
                        </div>
                        
                        <div class="form-row">
                            <div class="form-group">
                                <label>SKU</label>
                                <input type="text" id="productSKU" placeholder="e.g., BP-001 or FIL-PLA-175-BLK">
                            </div>
                            <div class="form-group">
                                <label>Low Stock Threshold</label>
                                <input type="number" id="productLowStock" min="0" value="5">
                            </div>
                        </div>
                        
                        <div class="form-group">
                            <label>Product Image</label>
                            <input type="file" id="productImage" accept="image/*" onchange="handleImageSelect(event)">
                            <small style="color: var(--text-muted);">Uploaded to Supabase Storage (products bucket)</small>
                            <div id="imagePreview" style="margin-top: 8px;"></div>
                        </div>
                        
                        <div class="form-row" id="partNumberRow">
                            <div class="form-group">
                                <label>Part Number</label>
                                <input type="text" id="productPartNumber">
                            </div>
                            <div class="form-group"></div>
                        </div>
                        
                        <div class="form-group">
                            <label style="display: flex; align-items: center; cursor: pointer;">
                                <input type="checkbox" id="productActive" checked style="margin-right: 8px;">
                                <span>Product is Active (visible to customers)</span>
                            </label>
                        </div>
                        
                        <div class="form-group">
                            <label style="display: flex; align-items: center; cursor: pointer;">
                                <input type="checkbox" id="productFeatured" style="margin-right: 8px;">
                                <span>Featured Product</span>
                            </label>
                        </div>
                        
                        <div class="form-group">
                            <label style="display: flex; align-items: center; cursor: pointer;">
                                <input type="checkbox" id="productHas3DModel" style="margin-right: 8px;" onchange="toggle3DModelSection()">
                                <span>Has 3D Model (enable interactive 3D viewer)</span>
                            </label>
                        </div>
                        
                        <div id="3dModelSection" style="display: none; border-left: 3px solid var(--primary-color); padding-left: 16px; margin-top: 12px;">
                            <div class="form-group">
                                <label>3D Model (.glb / .gltf) *</label>
                                <input type="file" id="product3DModelFile" accept=".glb,.gltf,model/gltf-binary,model/gltf+json,application/octet-stream" onchange="handle3DModelSelect(event)">
                                <small style="color: var(--text-muted); display: block; margin-top: 4px;">
                                    📦 Required for 3D viewer. Max 10 MB. Upload from Files app.
                                </small>
                                <div id="modelPreview" style="margin-top: 8px; color: var(--text-muted); font-size: 14px;"></div>
                                <div id="modelViewer" style="margin-top: 12px; display: none;"></div>
                                <div id="uploadProgress" style="margin-top: 8px; display: none;">
                                    <div style="background: var(--dark-bg); border-radius: 4px; height: 6px; overflow: hidden;">
                                        <div id="progressBar" style="background: var(--primary-color); height: 100%; width: 0%; transition: width 0.3s;"></div>
                                    </div>
                                    <div id="progressText" style="font-size: 12px; margin-top: 4px; color: var(--text-muted);"></div>
                                </div>
                            </div>
                            
                            <div class="form-group">
                                <label>iOS AR Model (.usdz) <em style="color: var(--text-muted); font-weight: normal;">(Optional)</em></label>
                                <input type="file" id="productIOSModelFile" accept=".usdz,model/vnd.usdz+zip" onchange="handleIOSModelSelect(event)">
                                <small style="color: var(--text-muted); display: block; margin-top: 4px;">
                                    📱 Enables "View in Your Space" AR on iPhone/iPad. Upload USDZ from Files app.
                                </small>
                                <div id="iosModelPreview" style="margin-top: 8px; color: var(--text-muted); font-size: 14px;"></div>
                            </div>
                            
                            <div style="background: rgba(0, 217, 255, 0.08); border: 2px solid rgba(0, 217, 255, 0.3); border-radius: 8px; padding: 16px; margin-top: 16px;">
                                <strong style="color: var(--primary-color); font-size: 15px;">📱 How to make a 3D model with your iPhone:</strong>
                                <ol style="margin: 12px 0 0 20px; font-size: 13px; color: var(--text-muted); line-height: 1.7;">
                                    <li><strong>Download a 3D scanning app:</strong>
                                        <ul style="margin: 4px 0 8px 20px;">
                                            <li><strong>Polycam</strong> (free, recommended) - App Store</li>
                                            <li><strong>KIRI Engine</strong> (free) - App Store</li>
                                            <li><strong>3D Scanner App</strong> (paid, high quality)</li>
                                        </ul>
                                    </li>
                                    <li><strong>Scan your auto part:</strong> Walk around the part slowly, capturing it from all angles (takes 1-2 minutes)</li>
                                    <li><strong>Process:</strong> The app will convert your photos into a 3D model</li>
                                    <li><strong>Export:</strong> Save as GLB or USDZ to your Files app</li>
                                    <li><strong>Upload here:</strong> Tap the file picker above and select your model from Files</li>
                                </ol>
                                <div style="margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(0, 217, 255, 0.2);">
                                    <strong style="color: var(--primary-color);">💡 Other options:</strong>
                                    <ul style="margin: 6px 0 0 20px; font-size: 12px; color: var(--text-muted);">
                                        <li><strong>AI generation:</strong> Meshy.ai, Luma Genie (photo → 3D)</li>
                                        <li><strong>Desktop software:</strong> Blender (free), TinkerCAD</li>
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <div class="modal-footer">
                        <button type="button" onclick="closeProductModal()" class="btn btn-outline">Cancel</button>
                        <button type="submit" class="btn btn-primary" id="saveProductBtn">
                            <span id="saveProductBtnText">Save Product</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', modalHTML);
}

async function editProduct(id) {
    try {
        const { data: product, error } = await supabaseClient
            .from('products')
            .select('*')
            .eq('id', id)
            .single();
        
        if (error) throw error;
        
        currentEditingProductId = id;
        selectedImageFile = null;
        selected3DModelFile = null;
        selectedIOSModelFile = null;
        
        const modalHTML = `
            <div id="productModal" class="modal-overlay" onclick="closeModalOnOutsideClick(event)">
                <div class="modal-content" style="max-width: 700px;">
                    <div class="modal-header">
                        <h2>Edit Product</h2>
                        <button onclick="closeProductModal()" class="modal-close">&times;</button>
                    </div>
                    <form id="productForm" onsubmit="saveProduct(event)">
                        <div class="modal-body">
                            <div class="form-group">
                                <label>Product Name *</label>
                                <input type="text" id="productName" value="${escapeHtml(product.name)}" required>
                            </div>
                            
                            <div class="form-row">
                                <div class="form-group">
                                    <label>Product Type *</label>
                                    <select id="productKind" required onchange="toggleFilamentSection()">
                                        <option value="auto_part" ${(product.product_kind || 'auto_part') === 'auto_part' ? 'selected' : ''}>Auto Part</option>
                                        <option value="filament" ${product.product_kind === 'filament' ? 'selected' : ''}>3D Filament</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label>Location *</label>
                                    <input type="text" id="productLocation" value="${escapeHtml(product.location)}" required>
                                </div>
                            </div>
                            
                            <div class="form-row">
                                <div class="form-group">
                                    <label>Category *</label>
                                    <input type="text" id="productCategory" value="${escapeHtml(product.category)}" required>
                                </div>
                                <div class="form-group">
                                    <label>Brand / Manufacturer</label>
                                    <input type="text" id="productManufacturer" value="${escapeHtml(product.manufacturer || '')}" placeholder="e.g., Bosch, eSUN, Polymaker">
                                </div>
                            </div>
                            
                            <div id="filamentSection" style="display: ${product.product_kind === 'filament' ? 'block' : 'none'}; border-left: 3px solid var(--primary-color); padding-left: 16px; margin: 8px 0 16px;">
                                <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 12px;">Filament specs (required for filament products)</p>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label>Material *</label>
                                        <select id="filamentMaterial">
                                            <option value="">Select material</option>
                                            ${['PLA','PETG','ABS','TPU','ASA','Other'].map(m =>
                                                `<option value="${m}" ${product.filament_material === m ? 'selected' : ''}>${m}</option>`
                                            ).join('')}
                                        </select>
                                    </div>
                                    <div class="form-group">
                                        <label>Diameter (mm) *</label>
                                        <select id="filamentDiameter">
                                            <option value="">Select diameter</option>
                                            <option value="1.75" ${String(product.filament_diameter_mm) === '1.75' ? 'selected' : ''}>1.75 mm</option>
                                            <option value="2.85" ${String(product.filament_diameter_mm) === '2.85' ? 'selected' : ''}>2.85 mm</option>
                                        </select>
                                    </div>
                                </div>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label>Colour *</label>
                                        <input type="text" id="filamentColour" value="${escapeHtml(product.filament_colour || '')}" placeholder="e.g., Black, White, Red">
                                    </div>
                                    <div class="form-group">
                                        <label>Spool weight (g) *</label>
                                        <input type="number" id="filamentSpoolWeight" min="1" step="1" value="${product.filament_spool_weight_g || ''}" placeholder="e.g., 1000 for 1 kg">
                                    </div>
                                </div>
                            </div>
                            
                            <div class="form-row">
                                <div class="form-group">
                                    <label>Price (KES) *</label>
                                    <input type="number" id="productPrice" step="0.01" min="0" value="${product.price_kes}" required>
                                </div>
                                <div class="form-group">
                                    <label>Stock Quantity *</label>
                                    <input type="number" id="productStock" min="0" value="${product.stock_quantity}" required>
                                </div>
                            </div>
                            
                            <div class="form-group">
                                <label>Description</label>
                                <textarea id="productDescription" rows="3">${escapeHtml(product.description || '')}</textarea>
                            </div>
                            
                            <div class="form-row">
                                <div class="form-group">
                                    <label>SKU</label>
                                    <input type="text" id="productSKU" value="${escapeHtml(product.sku || '')}">
                                </div>
                                <div class="form-group">
                                    <label>Low Stock Threshold</label>
                                    <input type="number" id="productLowStock" min="0" value="${product.low_stock_threshold || 5}">
                                </div>
                            </div>
                            
                            <div class="form-group">
                                <label>Product Image</label>
                                ${product.primary_image_path ? `
                                    <div style="margin-bottom: 8px;">
                                        <div style="color: var(--text-muted); font-size: 14px; margin-bottom: 4px;">Current image:</div>
                                        <img src="${getProductImageUrl(product.primary_image_path)}" 
                                             alt="Current product image" 
                                             style="max-width: 200px; max-height: 200px; border-radius: 4px; border: 1px solid var(--border-color);">
                                    </div>
                                ` : ''}
                                <input type="file" id="productImage" accept="image/*" onchange="handleImageSelect(event)">
                                <small style="color: var(--text-muted);">Upload new image to replace current (or leave empty to keep existing)</small>
                                <div id="imagePreview" style="margin-top: 8px;"></div>
                            </div>
                            
                            <div class="form-row" id="partNumberRow">
                                <div class="form-group">
                                    <label>Part Number</label>
                                    <input type="text" id="productPartNumber" value="${escapeHtml(product.part_number || '')}">
                                </div>
                                <div class="form-group"></div>
                            </div>
                            
                            <div class="form-group">
                                <label style="display: flex; align-items: center; cursor: pointer;">
                                    <input type="checkbox" id="productActive" ${product.is_active ? 'checked' : ''} style="margin-right: 8px;">
                                    <span>Product is Active (visible to customers)</span>
                                </label>
                            </div>
                            
                            <div class="form-group">
                                <label style="display: flex; align-items: center; cursor: pointer;">
                                    <input type="checkbox" id="productFeatured" ${product.featured ? 'checked' : ''} style="margin-right: 8px;">
                                    <span>Featured Product</span>
                                </label>
                            </div>
                            
                            <div class="form-group">
                                <label style="display: flex; align-items: center; cursor: pointer;">
                                    <input type="checkbox" id="productHas3DModel" ${product.has_3d_model ? 'checked' : ''} style="margin-right: 8px;" onchange="toggle3DModelSection()">
                                    <span>Has 3D Model (enable interactive 3D viewer)</span>
                                </label>
                            </div>
                            
                            <div id="3dModelSection" style="display: ${product.has_3d_model ? 'block' : 'none'}; border-left: 3px solid var(--primary-color); padding-left: 16px; margin-top: 12px;">
                                ${product.model_path ? `
                                    <div style="margin-bottom: 12px; padding: 8px; background: var(--surface-color); border-radius: 4px;">
                                        <div style="color: var(--text-muted); font-size: 14px; margin-bottom: 4px;">Current 3D model:</div>
                                        <div style="font-family: monospace; font-size: 13px; color: var(--text-color);">📦 ${escapeHtml(product.model_path)}</div>
                                    </div>
                                ` : ''}
                                
                                <div class="form-group">
                                    <label>3D Model (.glb / .gltf)</label>
                                    <input type="file" id="product3DModelFile" accept=".glb,.gltf" onchange="handle3DModelSelect(event)">
                                    <small style="color: var(--text-muted); display: block; margin-top: 4px;">
                                        Upload new model to replace current (or leave empty to keep existing). Max 10 MB.
                                    </small>
                                    <div id="modelPreview" style="margin-top: 8px; color: var(--text-muted); font-size: 14px;"></div>
                                </div>
                                
                                ${product.model_ios_path ? `
                                    <div style="margin-bottom: 12px; padding: 8px; background: var(--surface-color); border-radius: 4px;">
                                        <div style="color: var(--text-muted); font-size: 14px; margin-bottom: 4px;">Current iOS AR model:</div>
                                        <div style="font-family: monospace; font-size: 13px; color: var(--text-color);">📱 ${escapeHtml(product.model_ios_path)}</div>
                                    </div>
                                ` : ''}
                                
                                <div class="form-group">
                                    <label>iOS AR Model (.usdz) <em style="color: var(--text-muted); font-weight: normal;">(Optional)</em></label>
                                    <input type="file" id="productIOSModelFile" accept=".usdz" onchange="handleIOSModelSelect(event)">
                                    <small style="color: var(--text-muted); display: block; margin-top: 4px;">
                                        📱 Enables "View in Your Space" AR on iPhone/iPad.
                                    </small>
                                    <div id="iosModelPreview" style="margin-top: 8px; color: var(--text-muted); font-size: 14px;"></div>
                                </div>
                            </div>
                        </div>
                        
                        <div class="modal-footer">
                            <button type="button" onclick="confirmDeleteProduct('${id}')" class="btn btn-danger">Delete Product</button>
                            <div style="flex: 1;"></div>
                            <button type="button" onclick="closeProductModal()" class="btn btn-outline">Cancel</button>
                            <button type="submit" class="btn btn-primary" id="saveProductBtn">
                                <span id="saveProductBtnText">Update Product</span>
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        `;
        
        document.body.insertAdjacentHTML('beforeend', modalHTML);
        
    } catch (error) {
        console.error('Edit product error:', error);
        showError('Failed to load product: ' + error.message);
    }
}

function handleImageSelect(event) {
    const file = event.target.files[0];
    if (!file) {
        selectedImageFile = null;
        document.getElementById('imagePreview').innerHTML = '';
        return;
    }
    
    if (!file.type.startsWith('image/')) {
        showError('Please select an image file');
        event.target.value = '';
        return;
    }
    
    if (file.size > 5 * 1024 * 1024) {
        showError('Image size must be less than 5MB');
        event.target.value = '';
        return;
    }
    
    selectedImageFile = file;
    
    const reader = new FileReader();
    reader.onload = (e) => {
        document.getElementById('imagePreview').innerHTML = `
            <img src="${e.target.result}" style="max-width: 200px; max-height: 200px; border-radius: 4px; border: 1px solid var(--border-color);">
        `;
    };
    reader.readAsDataURL(file);
}

function handle3DModelSelect(event) {
    const file = event.target.files[0];
    const previewEl = document.getElementById('modelPreview');
    const viewerEl = document.getElementById('modelViewer');
    
    if (!file) {
        selected3DModelFile = null;
        previewEl.innerHTML = '';
        if (viewerEl) viewerEl.style.display = 'none';
        return;
    }
    
    // Validate file extension (works even if accept attribute is permissive for iOS)
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['glb', 'gltf'].includes(ext)) {
        showError('Please select a GLB or GLTF file (.glb or .gltf extension required)');
        event.target.value = '';
        previewEl.innerHTML = '';
        if (viewerEl) viewerEl.style.display = 'none';
        return;
    }
    
    if (file.size > 10 * 1024 * 1024) {
        showError('3D model size must be less than 10MB. Consider optimizing the model or using a compression tool like gltf-pipeline.');
        event.target.value = '';
        previewEl.innerHTML = '';
        if (viewerEl) viewerEl.style.display = 'none';
        return;
    }
    
    selected3DModelFile = file;
    
    const sizeMB = (file.size / 1024 / 1024).toFixed(2);
    const sizeWarning = file.size > 5 * 1024 * 1024 ? 
        ' ⚠️ <span style="color: var(--warning);">Large file - may be slow to load</span>' : 
        ' ✓ <span style="color: var(--success);">Good size</span>';
    
    previewEl.innerHTML = `
        <div style="padding: 8px; background: var(--surface-color); border-radius: 4px;">
            📦 <strong>${file.name}</strong> (${sizeMB} MB)${sizeWarning}
        </div>
    `;
    
    // Show 3D preview
    if (viewerEl) {
        const objectURL = URL.createObjectURL(file);
        viewerEl.innerHTML = `
            <div style="margin-top: 8px; padding: 8px; background: rgba(0, 217, 255, 0.05); border: 1px solid rgba(0, 217, 255, 0.2); border-radius: 8px;">
                <div style="font-size: 12px; color: var(--primary-color); margin-bottom: 8px; font-weight: 600;">3D Preview:</div>
                <model-viewer 
                    src="${objectURL}"
                    alt="3D Model Preview"
                    auto-rotate
                    camera-controls
                    style="width: 100%; height: 300px; background-color: #1a1a1a; border-radius: 6px;"
                    loading="eager"
                    reveal="auto">
                </model-viewer>
            </div>
        `;
        viewerEl.style.display = 'block';
    }
}

function handleIOSModelSelect(event) {
    const file = event.target.files[0];
    const previewEl = document.getElementById('iosModelPreview');
    
    if (!file) {
        selectedIOSModelFile = null;
        previewEl.innerHTML = '';
        return;
    }
    
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext !== 'usdz') {
        showError('Please select a USDZ file for iOS AR');
        event.target.value = '';
        previewEl.innerHTML = '';
        return;
    }
    
    if (file.size > 10 * 1024 * 1024) {
        showError('iOS model size must be less than 10MB');
        event.target.value = '';
        previewEl.innerHTML = '';
        return;
    }
    
    selectedIOSModelFile = file;
    
    const sizeMB = (file.size / 1024 / 1024).toFixed(2);
    previewEl.innerHTML = `
        <div style="padding: 8px; background: var(--surface-color); border-radius: 4px;">
            📱 <strong>${file.name}</strong> (${sizeMB} MB) ✓ <span style="color: var(--success);">Ready for iOS AR</span>
        </div>
    `;
}

async function saveProduct(event) {
    event.preventDefault();
    
    const saveBtn = document.getElementById('saveProductBtn');
    const saveBtnText = document.getElementById('saveProductBtnText');
    const originalText = saveBtnText.textContent;
    
    saveBtn.disabled = true;
    saveBtnText.textContent = 'Saving...';
    
    try {
        const has3DModel = document.getElementById('productHas3DModel').checked;
        const productKind = document.getElementById('productKind')?.value || 'auto_part';
        
        // Validate 3D model if enabled
        if (has3DModel && !currentEditingProductId && !selected3DModelFile) {
            showError('Please upload a 3D model file (.glb or .gltf) when enabling 3D model support');
            saveBtn.disabled = false;
            saveBtnText.textContent = originalText;
            return;
        }
        
        let filamentMaterial = null;
        let filamentDiameter = null;
        let filamentColour = null;
        let filamentSpoolWeight = null;
        
        if (productKind === 'filament') {
            filamentMaterial = document.getElementById('filamentMaterial')?.value || '';
            filamentDiameter = document.getElementById('filamentDiameter')?.value || '';
            filamentColour = document.getElementById('filamentColour')?.value.trim() || '';
            filamentSpoolWeight = document.getElementById('filamentSpoolWeight')?.value || '';
            
            if (!filamentMaterial || !filamentDiameter || !filamentColour || !filamentSpoolWeight) {
                showError('Filament products require material, diameter, colour, and spool weight');
                saveBtn.disabled = false;
                saveBtnText.textContent = originalText;
                return;
            }
            
            filamentDiameter = parseFloat(filamentDiameter);
            filamentSpoolWeight = parseInt(filamentSpoolWeight, 10);
            
            // Default category for filaments if left blank/generic
            const catEl = document.getElementById('productCategory');
            if (catEl && !catEl.value.trim()) {
                catEl.value = 'Filament';
            }
        }
        
        const productData = {
            name: document.getElementById('productName').value.trim(),
            category: document.getElementById('productCategory').value.trim() || (productKind === 'filament' ? 'Filament' : ''),
            location: document.getElementById('productLocation').value.trim(),
            price_kes: parseFloat(document.getElementById('productPrice').value),
            stock_quantity: parseInt(document.getElementById('productStock').value),
            description: document.getElementById('productDescription').value.trim() || null,
            sku: document.getElementById('productSKU').value.trim() || null,
            low_stock_threshold: parseInt(document.getElementById('productLowStock').value) || 5,
            manufacturer: document.getElementById('productManufacturer').value.trim() || null,
            part_number: document.getElementById('productPartNumber').value.trim() || null,
            is_active: document.getElementById('productActive').checked,
            featured: document.getElementById('productFeatured').checked,
            has_3d_model: has3DModel,
            product_kind: productKind,
            filament_material: productKind === 'filament' ? filamentMaterial : null,
            filament_diameter_mm: productKind === 'filament' ? filamentDiameter : null,
            filament_colour: productKind === 'filament' ? filamentColour : null,
            filament_spool_weight_g: productKind === 'filament' ? filamentSpoolWeight : null,
            created_by: currentUser.id
        };
        
        let productId = currentEditingProductId;
        
        if (currentEditingProductId) {
            saveBtnText.textContent = 'Updating...';
            const { error } = await supabaseClient
                .from('products')
                .update(productData)
                .eq('id', currentEditingProductId);
            
            if (error) throw error;
        } else {
            saveBtnText.textContent = 'Creating product...';
            const { data: newProduct, error } = await supabaseClient
                .from('products')
                .insert(productData)
                .select()
                .single();
            
            if (error) throw error;
            productId = newProduct.id;
        }
        
        if (selectedImageFile && productId) {
            saveBtnText.textContent = 'Uploading image...';
            
            const fileExt = selectedImageFile.name.split('.').pop();
            const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
            const filePath = `${productId}/${fileName}`;
            
            const { error: uploadError } = await supabaseClient.storage
                .from('products')
                .upload(filePath, selectedImageFile, {
                    cacheControl: '3600',
                    upsert: false
                });
            
            if (uploadError) throw uploadError;
            
            const { error: updateError } = await supabaseClient
                .from('products')
                .update({ primary_image_path: filePath })
                .eq('id', productId);
            
            if (updateError) throw updateError;
        }
        
        // Upload 3D model if provided
        if (selected3DModelFile && productId) {
            saveBtnText.textContent = 'Uploading 3D model...';
            
            const fileExt = selected3DModelFile.name.split('.').pop();
            const fileName = `model-${Date.now()}.${fileExt}`;
            const filePath = `${productId}/${fileName}`;
            
            const { error: uploadError } = await supabaseClient.storage
                .from('products-3d')
                .upload(filePath, selected3DModelFile, {
                    cacheControl: '3600',
                    upsert: false
                });
            
            if (uploadError) {
                // If bucket doesn't exist, provide helpful error
                if (uploadError.message?.includes('not found') || uploadError.message?.includes('bucket')) {
                    throw new Error('Storage bucket "products-3d" not found. Please create it in Supabase Dashboard (see 3D_MODEL_SETUP.md)');
                }
                throw uploadError;
            }
            
            const { error: updateError } = await supabaseClient
                .from('products')
                .update({ model_path: filePath })
                .eq('id', productId);
            
            if (updateError) throw updateError;
        }
        
        // Upload iOS model if provided
        if (selectedIOSModelFile && productId) {
            saveBtnText.textContent = 'Uploading iOS AR model...';
            
            const fileName = `model-ios-${Date.now()}.usdz`;
            const filePath = `${productId}/${fileName}`;
            
            const { error: uploadError } = await supabaseClient.storage
                .from('products-3d')
                .upload(filePath, selectedIOSModelFile, {
                    cacheControl: '3600',
                    upsert: false
                });
            
            if (uploadError) {
                if (uploadError.message?.includes('not found') || uploadError.message?.includes('bucket')) {
                    throw new Error('Storage bucket "products-3d" not found. Please create it in Supabase Dashboard (see 3D_MODEL_SETUP.md)');
                }
                throw uploadError;
            }
            
            const { error: updateError } = await supabaseClient
                .from('products')
                .update({ model_ios_path: filePath })
                .eq('id', productId);
            
            if (updateError) throw updateError;
        }
        
        showSuccess(currentEditingProductId ? 'Product updated successfully' : 'Product created successfully');
        closeProductModal();
        await refreshProductsTable();
        
    } catch (error) {
        console.error('Save product error:', error);
        showError('Failed to save product: ' + error.message);
        saveBtn.disabled = false;
        saveBtnText.textContent = originalText;
    }
}

async function confirmDeleteProduct(id) {
    if (!confirm('Are you sure you want to delete this product? This action cannot be undone.')) {
        return;
    }
    
    try {
        const { data: product } = await supabaseClient
            .from('products')
            .select('primary_image_path')
            .eq('id', id)
            .single();
        
        if (product?.primary_image_path) {
            await supabaseClient.storage
                .from('products')
                .remove([product.primary_image_path]);
        }
        
        const { error } = await supabaseClient
            .from('products')
            .delete()
            .eq('id', id);
        
        if (error) throw error;
        
        showSuccess('Product deleted successfully');
        closeProductModal();
        await refreshProductsTable();
        
    } catch (error) {
        console.error('Delete product error:', error);
        showError('Failed to delete product: ' + error.message);
    }
}

function closeProductModal() {
    const modal = document.getElementById('productModal');
    if (modal) {
        modal.remove();
    }
    currentEditingProductId = null;
    selectedImageFile = null;
    selected3DModelFile = null;
    selectedIOSModelFile = null;
}

// Toggle 3D model section visibility
function toggle3DModelSection() {
    const checkbox = document.getElementById('productHas3DModel');
    const section = document.getElementById('3dModelSection');
    if (checkbox && section) {
        section.style.display = checkbox.checked ? 'block' : 'none';
    }
}

function toggleFilamentSection() {
    const kind = document.getElementById('productKind')?.value || 'auto_part';
    const section = document.getElementById('filamentSection');
    const categoryInput = document.getElementById('productCategory');
    const partNumberRow = document.getElementById('partNumberRow');
    
    if (section) {
        section.style.display = kind === 'filament' ? 'block' : 'none';
    }
    
    if (kind === 'filament' && categoryInput && !categoryInput.value.trim()) {
        categoryInput.value = 'Filament';
        categoryInput.placeholder = 'Filament';
    } else if (kind === 'auto_part' && categoryInput) {
        categoryInput.placeholder = 'e.g., Brake Pads, Filters';
    }
    
    if (partNumberRow) {
        partNumberRow.style.display = kind === 'filament' ? 'none' : 'flex';
    }
}

function closeModalOnOutsideClick(event) {
    if (event.target.classList.contains('modal-overlay')) {
        closeProductModal();
    }
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function viewOrder(id) {
    showError('Order details view coming soon.');
}

function viewRequest(id) {
    showError('Request details view coming soon.');
}

async function approvePrintJob(id) {
    if (!confirm('Approve this print job?')) return;
    
    try {
        const { error } = await supabaseClient
            .from('print_jobs')
            .update({ 
                status: 'approved',
                approved_by: currentUser.id,
                approved_at: new Date().toISOString()
            })
            .eq('id', id);
        
        if (error) throw error;
        
        showSuccess('Print job approved');
        await refreshPrintQueue();
    } catch (error) {
        showError('Failed to approve job: ' + error.message);
    }
}

async function confirmBedClear(id) {
    if (!confirm('Confirm that the print bed is clear and ready?')) return;
    
    try {
        const { error } = await supabaseClient
            .from('print_jobs')
            .update({
                bed_clear_confirmed: true,
                bed_clear_confirmed_by: currentUser.id,
                bed_clear_confirmed_at: new Date().toISOString(),
                status: 'printing',
                started_at: new Date().toISOString()
            })
            .eq('id', id);
        
        if (error) throw error;
        
        showSuccess('Print job started');
        await refreshPrintQueue();
    } catch (error) {
        showError('Failed to start job: ' + error.message);
    }
}

async function markJobComplete(id) {
    if (!confirm('Mark this print job as complete?')) return;
    
    try {
        const { error } = await supabaseClient
            .from('print_jobs')
            .update({
                status: 'done',
                completed_at: new Date().toISOString()
            })
            .eq('id', id);
        
        if (error) throw error;
        
        showSuccess('Print job marked as complete');
        await refreshPrintQueue();
    } catch (error) {
        showError('Failed to complete job: ' + error.message);
    }
}

async function markJobFailed(id) {
    const reason = prompt('Enter failure reason:');
    if (!reason) return;
    
    try {
        const { error } = await supabaseClient
            .from('print_jobs')
            .update({
                status: 'failed',
                failed_at: new Date().toISOString(),
                failure_reason: reason
            })
            .eq('id', id);
        
        if (error) throw error;
        
        showSuccess('Print job marked as failed');
        await refreshPrintQueue();
    } catch (error) {
        showError('Failed to mark job as failed: ' + error.message);
    }
}

async function generateDailyReport() {
    try {
        const today = new Date().toISOString().split('T')[0];
        
        // Get today's data
        const { data: orders } = await supabaseClient
            .from('orders')
            .select('*')
            .gte('created_at', today);
        
        const { data: requests } = await supabaseClient
            .from('custom_part_requests')
            .select('*')
            .gte('created_at', today);
        
        const totalRevenue = orders?.reduce((sum, o) => sum + parseFloat(o.total_kes || 0), 0) || 0;
        
        const reportData = {
            total_orders: orders?.length || 0,
            total_revenue: totalRevenue,
            total_requests: requests?.length || 0,
            orders_by_status: {},
            requests_by_type: {}
        };
        
        // Save report
        const { error } = await supabaseClient
            .from('reports')
            .insert({
                report_type: 'daily_summary',
                report_date: today,
                data: reportData,
                generated_by: currentUser.id
            });
        
        if (error) throw error;
        
        showSuccess('Daily report generated');
        await refreshReports();
    } catch (error) {
        showError('Failed to generate report: ' + error.message);
    }
}

function viewReport(id) {
    showError('Report details view coming soon.');
}

function openSignInUserModal() {
    closeSignInUserModal();
    
    const modalHTML = `
        <div id="signInUserModal" class="modal-overlay" onclick="closeSignInUserModalOnOutsideClick(event)">
            <div class="modal-content" style="max-width: 440px;" role="dialog" aria-modal="true" aria-labelledby="signInUserTitle">
                <div class="modal-header">
                    <h2 id="signInUserTitle">Switch account</h2>
                    <button type="button" onclick="closeSignInUserModal()" class="modal-close" aria-label="Close">&times;</button>
                </div>
                <form id="signInUserForm" method="post" action="#" autocomplete="on" onsubmit="submitSignInUser(event)">
                    <div class="modal-body">
                        <p style="color: var(--text-muted); font-size: 14px; margin: 0 0 16px;">
                            Switch to another company account already created in Supabase Auth.
                            This replaces the current session. Password or passkey (Face ID / Touch ID).
                        </p>
                        <div class="form-group">
                            <label for="signInUserEmail">Company Email *</label>
                            <input
                                type="email"
                                id="signInUserEmail"
                                name="username"
                                inputmode="email"
                                autocapitalize="none"
                                autocorrect="off"
                                spellcheck="false"
                                autocomplete="username webauthn"
                                required
                                placeholder="user@knightwatts.com"
                            >
                        </div>
                        <div class="form-group">
                            <label for="signInUserPassword">Password</label>
                            <input
                                type="password"
                                id="signInUserPassword"
                                name="password"
                                autocomplete="current-password"
                                placeholder="••••••••"
                            >
                        </div>
                        <div id="signInUserError" class="error-message" style="display: none;"></div>
                    </div>
                    <div class="modal-footer" style="flex-wrap: wrap; gap: 8px;">
                        <button type="button" class="btn btn-secondary" onclick="closeSignInUserModal()">Cancel</button>
                        <button type="button" class="btn btn-outline" id="signInUserPasskeyBtn">Sign in with passkey</button>
                        <button type="submit" class="btn btn-primary" id="signInUserSubmitBtn">Sign In</button>
                    </div>
                </form>
            </div>
        </div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', modalHTML);
    
    const emailInput = document.getElementById('signInUserEmail');
    if (emailInput) emailInput.focus();

    if (typeof wirePasskeyLoginUI === 'function' && supabaseClient) {
        wirePasskeyLoginUI({
            supabase: supabaseClient,
            passkeyButtonId: 'signInUserPasskeyBtn',
            errorDivId: 'signInUserError',
            onSignedIn: async (data) => {
                closeSignInUserModal();
                if (typeof showSuccess === 'function') {
                    showSuccess(`Signed in with passkey as ${data?.user?.email || 'user'}.`);
                }
                if (data?.user && !currentUser) {
                    await loadUserProfile(data.user);
                }
            }
        });
    }
}

function closeSignInUserModal() {
    const modal = document.getElementById('signInUserModal');
    if (modal) modal.remove();
}

function closeSignInUserModalOnOutsideClick(event) {
    if (event.target.classList.contains('modal-overlay') && event.target.id === 'signInUserModal') {
        closeSignInUserModal();
    }
}

async function submitSignInUser(event) {
    event.preventDefault();
    
    const email = document.getElementById('signInUserEmail')?.value?.trim();
    const password = document.getElementById('signInUserPassword')?.value;
    const errorDiv = document.getElementById('signInUserError');
    const submitBtn = document.getElementById('signInUserSubmitBtn');
    
    if (errorDiv) {
        errorDiv.style.display = 'none';
        errorDiv.textContent = '';
    }
    
    if (!email || !password) {
        if (errorDiv) {
            errorDiv.textContent = 'Email and password are required for password sign-in. Or use Sign in with passkey.';
            errorDiv.style.display = 'block';
        }
        return;
    }
    
    const originalText = submitBtn ? submitBtn.textContent : 'Sign In';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in...';
    }
    
    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email,
            password
        });
        
        if (error) throw error;
        
        closeSignInUserModal();
        showSuccess(`Signed in as ${email}. Use Sign Out in the sidebar to switch accounts.`);
        
        // Profile + panel refresh via onAuthStateChange (SIGNED_IN)
        if (data?.user && !currentUser) {
            await loadUserProfile(data.user);
        }
    } catch (error) {
        console.error('Sign in user error:', error);
        const message = (error.message || '').toLowerCase().includes('invalid login credentials')
            ? 'Wrong email or password. Check the credentials created in the Supabase Auth dashboard.'
            : (error.message || 'Sign in failed. Please try again.');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }
}

function editUser(id) {
    showError('User role editing coming soon. Use Supabase Dashboard for now.');
}

// Make functions globally available
window.loadPage = loadPage;
window.navigateToRoute = navigateToRoute;
window.openAddProductModal = openAddProductModal;
window.editProduct = editProduct;
window.viewOrder = viewOrder;
window.viewRequest = viewRequest;
window.approvePrintJob = approvePrintJob;
window.confirmBedClear = confirmBedClear;
window.markJobComplete = markJobComplete;
window.markJobFailed = markJobFailed;
window.generateDailyReport = generateDailyReport;
window.viewReport = viewReport;
window.openSignInUserModal = openSignInUserModal;
window.closeSignInUserModal = closeSignInUserModal;
window.closeSignInUserModalOnOutsideClick = closeSignInUserModalOnOutsideClick;
window.submitSignInUser = submitSignInUser;
window.editUser = editUser;
window.handleImageSelect = handleImageSelect;
window.handle3DModelSelect = handle3DModelSelect;
window.handleIOSModelSelect = handleIOSModelSelect;
window.saveProduct = saveProduct;
window.closeProductModal = closeProductModal;
window.closeModalOnOutsideClick = closeModalOnOutsideClick;
window.confirmDeleteProduct = confirmDeleteProduct;
window.toggle3DModelSection = toggle3DModelSection;
window.toggleFilamentSection = toggleFilamentSection;
