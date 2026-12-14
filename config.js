// ---------------------------------------------------------------
//  Inventory Tracker — configuration
//  Leave both values empty to run in DEMO mode (data stays in this
//  browser only). Paste your Supabase values to share data with
//  your team. Supabase → Project Settings → API.
// ---------------------------------------------------------------
window.APP_CONFIG = {
  SUPABASE_URL: "",        // Supabase not used — this app runs on Google Sheet (see README)
  SUPABASE_ANON_KEY: "",
  // Google Sheet connection (Apps Script web app: Execute as Me, Access Anyone). Login = User ID + password
  // from the Users tab of the "Inventory App Data" Sheet. Add ?demo to the link to see demo mode instead.
  GSHEET_API_URL: "https://script.google.com/macros/s/AKfycbxY6_QK6c8xyvS09FIjWMeyRwjprTz0oYIbizMpf3UrxzKfahZ3n1yK7XQh4c3-j_GB/exec",
  BUSINESS_NAME: "My Business",
  CURRENCY: "₹"
};
