/**
 * Authentication Configuration
 * Controls which auth providers are enabled in the customer shop
 */

const AUTH_CONFIG = {
    // OAuth Providers - set to true only when configured in Supabase
    providers: {
        google: false,  // Set to true once Google OAuth is configured in Supabase Auth settings
        github: false,
        apple: false
    },
    
    // Email auth (always enabled)
    email: {
        password: true,
        magic_link: true
    },
    
    // Passkey auth (experimental - requires Supabase passkey feature enabled)
    passkey: true
};

// Check if any OAuth provider is enabled
function isAnyOAuthEnabled() {
    return Object.values(AUTH_CONFIG.providers).some(enabled => enabled);
}

// Check if specific provider is enabled
function isProviderEnabled(providerName) {
    return AUTH_CONFIG.providers[providerName] === true;
}

// Export for use in other modules
if (typeof window !== 'undefined') {
    window.AUTH_CONFIG = AUTH_CONFIG;
    window.isAnyOAuthEnabled = isAnyOAuthEnabled;
    window.isProviderEnabled = isProviderEnabled;
}
