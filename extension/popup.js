let config = {
  dashboardUrl: null,
  userEmail: null,
  userId: null,
  accessToken: null,
  refreshToken: null,
  tokenExpiresAt: null,
  extensionSecret: null,
};

async function loadConfig() {
  const result = await chrome.storage.sync.get([
    'dashboardUrl',
    'userEmail',
    'userId',
    'accessToken',
    'refreshToken',
    'tokenExpiresAt',
    'extensionSecret',
    'userPassword',
  ]);

  // Scrub any legacy plaintext password from sync storage immediately.
  if (result.userPassword) {
    await chrome.storage.sync.remove(['userPassword']);
  }

  config = {
    dashboardUrl: result.dashboardUrl || null,
    userEmail: result.userEmail || null,
    userId: result.userId || null,
    accessToken: result.accessToken || null,
    refreshToken: result.refreshToken || null,
    tokenExpiresAt: result.tokenExpiresAt || null,
    extensionSecret: result.extensionSecret || null,
  };

  return Boolean(config.dashboardUrl && config.userEmail && (config.accessToken || config.refreshToken));
}

async function saveConfig() {
  await chrome.storage.sync.set({
    dashboardUrl: config.dashboardUrl,
    userEmail: config.userEmail,
    userId: config.userId,
    accessToken: config.accessToken,
    refreshToken: config.refreshToken,
    tokenExpiresAt: config.tokenExpiresAt,
    extensionSecret: config.extensionSecret,
  });
}

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function getFaviconUrl(url) {
  try {
    const domain = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
  } catch {
    return null;
  }
}

async function fetchAllBookmarks() {
  return new Promise((resolve) => {
    try {
      chrome.bookmarks.getTree((tree) => {
        const results = [];

        function walk(nodes) {
          for (const node of nodes) {
            if (node.url) {
              results.push({
                id: node.id,
                title: node.title || node.url,
                url: node.url,
              });
            } else if (node.children && node.children.length > 0) {
              walk(node.children);
            }
          }
        }

        walk(tree);
        resolve(results);
      });
    } catch (error) {
      console.error('Failed to read bookmarks:', error);
      resolve([]);
    }
  });
}

let fetchedBookmarks = [];

function renderBookmarksPreview(bookmarks) {
  const container = document.getElementById('bookmarksPreview');
  if (!container) return;

  container.innerHTML = '';

  if (!bookmarks.length) {
    container.textContent = 'No bookmarks found.';
    return;
  }

  const maxToShow = 50;
  const list = document.createElement('ul');
  list.style.listStyle = 'none';
  list.style.padding = '0';
  list.style.margin = '0';

  bookmarks.slice(0, maxToShow).forEach((bm) => {
    const li = document.createElement('li');
    li.style.marginBottom = '6px';

    const titleEl = document.createElement('div');
    titleEl.style.fontWeight = '500';
    titleEl.style.fontSize = '12px';
    titleEl.textContent = bm.title;

    const urlEl = document.createElement('div');
    urlEl.style.fontSize = '11px';
    urlEl.style.color = '#9aa0a6';
    urlEl.textContent = bm.url;

    li.appendChild(titleEl);
    li.appendChild(urlEl);
    list.appendChild(li);
  });

  container.appendChild(list);

  if (bookmarks.length > maxToShow) {
    const info = document.createElement('div');
    info.style.marginTop = '4px';
    info.textContent = `Showing first ${maxToShow} of ${bookmarks.length} bookmarks. All will be imported.`;
    container.appendChild(info);
  }
}

function showStatus(message, type = 'success') {
  const statusEl = document.getElementById('status');
  statusEl.textContent = message;
  statusEl.className = `status ${type}`;
  statusEl.style.display = 'block';

  if (type === 'success') {
    setTimeout(() => {
      statusEl.style.display = 'none';
    }, 3000);
  }
}

async function ensureAccessToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.accessToken && (!config.tokenExpiresAt || config.tokenExpiresAt - 60 > nowSec)) {
    return config.accessToken;
  }

  if (config.refreshToken) {
    const response = await fetch(`${config.dashboardUrl}/api/auth-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.extensionSecret ? { 'x-extension-secret': config.extensionSecret } : {}),
      },
      body: JSON.stringify({ refreshToken: config.refreshToken }),
    });

    if (response.ok) {
      const result = await response.json();
      if (result.success && result.session?.access_token) {
        config.accessToken = result.session.access_token;
        config.refreshToken = result.session.refresh_token || config.refreshToken;
        config.tokenExpiresAt = result.session.expires_at || null;
        config.userId = result.user?.id || config.userId;
        await saveConfig();
        return config.accessToken;
      }
    }
  }

  throw new Error('Session expired. Please sign in again in extension settings.');
}

async function signInWithCredentials(dashboardUrl, email, password, extensionSecret) {
  const response = await fetch(`${dashboardUrl}/api/auth-user`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(extensionSecret ? { 'x-extension-secret': extensionSecret } : {}),
    },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    let errorText = 'Authentication failed';
    try {
      const errorData = await response.json();
      errorText = errorData.error || errorText;
    } catch {
      errorText = `HTTP ${response.status}: ${response.statusText}`;
    }
    throw new Error(errorText);
  }

  const result = await response.json();
  if (!result.success || !result.user || !result.session?.access_token) {
    throw new Error('Server did not return a valid session token');
  }
  return result;
}

async function buildAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const token = await ensureAccessToken();
  headers.Authorization = `Bearer ${token}`;
  if (config.extensionSecret) {
    headers['x-extension-secret'] = config.extensionSecret;
  }
  return headers;
}

async function fetchCategories() {
  try {
    const headers = await buildAuthHeaders();
    const response = await fetch(`${config.dashboardUrl}/api/categories`, { headers });
    if (!response.ok) {
      throw new Error('Failed to fetch categories');
    }
    const data = await response.json();
    return data.categories || [];
  } catch (error) {
    console.error('Failed to fetch categories:', error);
    return [];
  }
}

async function populateCategoryDropdown() {
  const selectEl = document.getElementById('categorySelect');
  const newCatContainer = document.getElementById('newCategoryContainer');

  if (!selectEl) return;

  try {
    const categories = await fetchCategories();
    selectEl.innerHTML = '';

    const defaultOpt = document.createElement('option');
    defaultOpt.value = 'Recently Added';
    defaultOpt.textContent = 'Recently Added';
    selectEl.appendChild(defaultOpt);

    categories.forEach((cat) => {
      if (cat.name !== 'Recently Added') {
        const opt = document.createElement('option');
        opt.value = cat.name;
        opt.textContent = cat.name;
        selectEl.appendChild(opt);
      }
    });

    const createOpt = document.createElement('option');
    createOpt.value = '__create_new__';
    createOpt.textContent = '+ Create New Category';
    selectEl.appendChild(createOpt);

    selectEl.addEventListener('change', () => {
      if (selectEl.value === '__create_new__') {
        newCatContainer.style.display = 'block';
        document.getElementById('newCategoryInput')?.focus();
      } else {
        newCatContainer.style.display = 'none';
      }
    });
  } catch (error) {
    console.error('Failed to populate categories:', error);
    selectEl.innerHTML = '<option value="Recently Added">Recently Added</option>';
  }
}

async function saveTabToDatabase(tabData) {
  const headers = await buildAuthHeaders();
  const response = await fetch(`${config.dashboardUrl}/api/save-tab`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...tabData,
      autoEnrich: true,
    }),
  });

  if (!response.ok) {
    let errorText = 'Failed to save';
    try {
      const errorData = await response.json();
      errorText = errorData.error || errorText;
    } catch {
      errorText = `HTTP ${response.status}: ${response.statusText}`;
    }
    throw new Error(errorText);
  }

  const result = await response.json();
  return { success: true, data: result };
}

function applyDarkMode() {
  const isDarkMode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (isDarkMode) {
    document.body.classList.add('dark');
  } else {
    document.body.classList.remove('dark');
  }

  if (window.matchMedia) {
    const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    darkModeQuery.addEventListener('change', applyDarkMode);
  }
}

async function initPopup() {
  applyDarkMode();

  const isConfigured = await loadConfig();

  if (!isConfigured) {
    document.getElementById('saveSection').style.display = 'none';
    document.getElementById('configSection').style.display = 'block';

    if (config.dashboardUrl) {
      document.getElementById('dashboardUrl').value = config.dashboardUrl;
    }
    if (config.userEmail) {
      document.getElementById('userEmail').value = config.userEmail;
    }
    if (config.extensionSecret) {
      document.getElementById('extensionSecret').value = config.extensionSecret;
    }
    return;
  }

  try {
    const tab = await getCurrentTab();

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.value = tab.title || 'Untitled';
    titleInput.className = 'tab-title-input';
    titleInput.style.cssText = `
      width: 100%;
      border: none;
      background: transparent;
      font-size: 13px;
      font-weight: 400;
      padding: 2px 0;
      margin-bottom: 2px;
      outline: none;
      font-family: 'Google Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    `;
    titleInput.style.color = '#e8eaed';

    const titleElement = document.getElementById('tabTitle');
    titleElement.innerHTML = '';
    titleElement.style.minHeight = '20px';
    titleElement.appendChild(titleInput);

    document.getElementById('tabUrl').textContent = tab.url;

    const favicon = getFaviconUrl(tab.url);
    if (favicon) {
      const favEl = document.getElementById('tabFavicon');
      favEl.addEventListener('error', () => {
        favEl.style.display = 'none';
      }, { once: true });
      favEl.src = favicon;
    }
  } catch (error) {
    console.error('Failed to load tab info:', error);
    showStatus('Failed to load tab information', 'error');
  }

  await populateCategoryDropdown();

  const importBtn = document.getElementById('importBookmarks');
  const confirmBtn = document.getElementById('confirmImport');
  const confirmContainer = document.getElementById('confirmImportContainer');
  const previewContainer = document.getElementById('bookmarksPreview');

  if (importBtn && confirmBtn && previewContainer) {
    importBtn.addEventListener('click', async () => {
      importBtn.disabled = true;
      const originalText = importBtn.textContent;
      importBtn.textContent = 'Fetching bookmarks...';

      try {
        fetchedBookmarks = await fetchAllBookmarks();
        renderBookmarksPreview(fetchedBookmarks);

        previewContainer.style.display = 'block';
        if (confirmContainer) {
          confirmContainer.style.display = fetchedBookmarks.length ? 'block' : 'none';
        } else {
          confirmBtn.style.display = fetchedBookmarks.length ? 'block' : 'none';
        }
      } catch (err) {
        console.error('Failed to fetch bookmarks:', err);
        showStatus('Failed to fetch bookmarks', 'error');
      } finally {
        importBtn.disabled = false;
        importBtn.textContent = originalText;
      }
    });

    confirmBtn.addEventListener('click', async () => {
      if (!fetchedBookmarks.length) return;

      confirmBtn.disabled = true;
      const originalText = confirmBtn.textContent;
      confirmBtn.textContent = 'Importing...';

      try {
        const headers = await buildAuthHeaders();
        const response = await fetch(`${config.dashboardUrl}/api/import-bookmarks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            bookmarks: fetchedBookmarks.map((bm) => ({
              title: bm.title,
              url: bm.url,
            })),
          }),
        });

        if (!response.ok) {
          let errorText = 'Import failed';
          try {
            const errorData = await response.json();
            errorText = errorData.error || errorText;
          } catch {
            errorText = `HTTP ${response.status}: ${response.statusText}`;
          }
          throw new Error(errorText);
        }

        const result = await response.json();
        showStatus(
          `Imported ${result.importedCount || 0} bookmarks (${result.skippedDuplicates || 0} duplicates skipped).`,
          'success'
        );

        fetchedBookmarks = [];
        previewContainer.style.display = 'none';
        previewContainer.innerHTML = '';
        if (confirmContainer) {
          confirmContainer.style.display = 'none';
        } else {
          confirmBtn.style.display = 'none';
        }
      } catch (err) {
        console.error('Import failed:', err);
        showStatus(`Import failed: ${err.message}`, 'error');
      } finally {
        confirmBtn.disabled = false;
        confirmBtn.textContent = originalText;
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', initPopup);

document.getElementById('saveConfig')?.addEventListener('click', async () => {
  const dashboardUrl = document.getElementById('dashboardUrl').value.trim().replace(/\/$/, '');
  const userEmail = document.getElementById('userEmail').value.trim();
  const userPassword = document.getElementById('userPassword').value.trim();
  const extensionSecret = document.getElementById('extensionSecret')?.value?.trim() || null;

  if (!dashboardUrl || !userEmail || !userPassword) {
    showStatus('Please fill in dashboard URL, email, and password', 'error');
    return;
  }

  try {
    new URL(dashboardUrl);
  } catch {
    showStatus('Please enter a valid URL', 'error');
    return;
  }

  if (!userEmail.includes('@')) {
    showStatus('Please enter a valid email', 'error');
    return;
  }

  try {
    // Exchange password once for a revocable JWT session instead of persisting plaintext password.
    const authResult = await signInWithCredentials(dashboardUrl, userEmail, userPassword, extensionSecret);
    config.dashboardUrl = dashboardUrl;
    config.userEmail = authResult.user.email;
    config.userId = authResult.user.id;
    config.accessToken = authResult.session.access_token;
    config.refreshToken = authResult.session.refresh_token;
    config.tokenExpiresAt = authResult.session.expires_at || null;
    config.extensionSecret = extensionSecret;

    await saveConfig();
    showStatus('Signed in securely (password not stored)', 'success');

    setTimeout(() => {
      window.location.reload();
    }, 1000);
  } catch (err) {
    showStatus(`Sign in failed: ${err.message}`, 'error');
  }
});

document.getElementById('openDashboard')?.addEventListener('click', () => {
  if (config.dashboardUrl) {
    chrome.tabs.create({ url: config.dashboardUrl });
  }
});

document.getElementById('switchAccount')?.addEventListener('click', async () => {
  await chrome.storage.sync.remove(['accessToken', 'refreshToken', 'tokenExpiresAt', 'userId', 'userPassword']);
  window.location.reload();
});

document.getElementById('saveTab')?.addEventListener('click', async () => {
  const saveBtn = document.getElementById('saveTab');
  const originalText = saveBtn.innerHTML;

  try {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<div class="loading"></div> Saving...';

    const tab = await getCurrentTab();
    const titleInput = document.querySelector('.tab-title-input');
    const description = document.getElementById('description').value.trim();

    const categorySelect = document.getElementById('categorySelect');
    const newCategoryInput = document.getElementById('newCategoryInput');
    let category = 'Recently Added';

    if (categorySelect) {
      if (categorySelect.value === '__create_new__' && newCategoryInput) {
        category = newCategoryInput.value.trim() || 'Recently Added';
      } else if (categorySelect.value && categorySelect.value !== '__loading__') {
        category = categorySelect.value;
      }
    }

    const tabData = {
      url: tab.url,
      title: titleInput ? titleInput.value.trim() : (tab.title || 'Untitled'),
      category,
      description: description || null,
      favicon: getFaviconUrl(tab.url),
      created_at: new Date().toISOString(),
    };

    if (!tabData.title.trim()) {
      throw new Error('Title cannot be empty');
    }

    const result = await saveTabToDatabase(tabData);
    const isDuplicate = Boolean(result?.data?.duplicate);

    saveBtn.innerHTML = isDuplicate ? 'Already Saved' : '<span class="saved-icon">✓</span> Saved & Profiled!';
    showStatus(
      isDuplicate ? 'Already in your Memorai archive.' : 'Website saved and queued for profiling.',
      'success'
    );

    document.getElementById('description').value = '';

    setTimeout(() => {
      saveBtn.disabled = false;
      saveBtn.innerHTML = originalText;
    }, 2000);
  } catch (error) {
    console.error('Save failed:', error);
    saveBtn.disabled = false;
    saveBtn.innerHTML = originalText;
    showStatus(`Failed to save: ${error.message}`, 'error');
  }
});

function resizePopup() {
  const body = document.body;
  const height = body.scrollHeight;
  document.body.style.height = `${Math.min(height, 600)}px`;
}

setTimeout(resizePopup, 100);
