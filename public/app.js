const API = '/api';
let TOKEN = localStorage.getItem('to_token') || null; // fine here: plain browser page, not a claude.ai artifact sandbox
let ME = null;
let CACHE = { vehicles: [], drivers: [], trips: [], maintenance: [], fuel: [], expenses: [] };
let currentView = 'dashboard';
let utilChart = null;

// ---------- API helper ----------
async function api(method, pathStr, body) {
  const res = await fetch(API + pathStr, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const isCsv = res.headers.get('content-type')?.includes('text/csv');
  if (isCsv) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function toast(msg, isError) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast' + (isError ? ' error' : '');
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

function slug(s) { return s.replace(/\s+/g, '-'); }
function badge(status) { return `<span class="badge badge-${slug(status)}">${status}</span>`; }
function railColor(status) {
  return { Available: 'var(--teal)', 'On Trip': 'var(--amber)', 'In Shop': 'var(--red)', Retired: 'var(--ink-400)',
    Suspended: 'var(--red)', 'Off Duty': 'var(--ink-400)', Draft: 'var(--ink-400)', Dispatched: 'var(--amber)',
    Completed: 'var(--teal)', Cancelled: 'var(--red)' }[status] || 'var(--ink-400)';
}

// ---------- Auth ----------
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  try {
    const data = await api('POST', '/auth/login', { email, password });
    TOKEN = data.token;
    localStorage.setItem('to_token', TOKEN);
    ME = data.user;
    enterApp();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.querySelectorAll('.demo-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    document.getElementById('login-email').value = chip.dataset.email;
    document.getElementById('login-password').value = 'password123';
  });
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try { await api('POST', '/auth/logout'); } catch (e) {}
  TOKEN = null; ME = null;
  localStorage.removeItem('to_token');
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
});

async function tryResume() {
  if (!TOKEN) return;
  try {
    const data = await api('GET', '/auth/me');
    ME = data.user;
    enterApp();
  } catch (e) {
    TOKEN = null; localStorage.removeItem('to_token');
  }
}

function enterApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-name').textContent = ME.name;
  document.getElementById('user-role').textContent = ME.role.replace(/([A-Z])/g, ' $1').trim();
  document.getElementById('user-avatar').textContent = ME.name.split(' ').map(w => w[0]).slice(0, 2).join('');

  const rolePerms = {
    FleetManager: ['dashboard:read','vehicles:read','drivers:read','trips:read','maintenance:read','fuel:read','reports:read'],
    Driver: ['dashboard:read','vehicles:read','drivers:read','trips:read','fuel:read'],
    SafetyOfficer: ['dashboard:read','drivers:read','vehicles:read','trips:read','reports:read'],
    FinancialAnalyst: ['dashboard:read','reports:read','fuel:read','vehicles:read','drivers:read','trips:read']
  }[ME.role] || [];

  document.querySelectorAll('.nav-item').forEach(item => {
    if (!rolePerms.includes(item.dataset.perm)) item.style.display = 'none';
    else item.style.display = 'flex';
  });

  renderView('dashboard');
}

// ---------- Nav ----------
document.getElementById('nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-item');
  if (!btn) return;
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderView(btn.dataset.view);
});

const VIEW_META = {
  dashboard: { title: 'Dashboard', eyebrow: 'OPERATIONS OVERVIEW' },
  vehicles: { title: 'Vehicle Registry', eyebrow: 'FLEET ASSETS' },
  drivers: { title: 'Drivers', eyebrow: 'PERSONNEL & COMPLIANCE' },
  trips: { title: 'Trips', eyebrow: 'DISPATCH' },
  maintenance: { title: 'Maintenance', eyebrow: 'SERVICE LOG' },
  fuel: { title: 'Fuel & Expenses', eyebrow: 'COST TRACKING' },
  reports: { title: 'Reports & Analytics', eyebrow: 'INSIGHTS' },
};

async function renderView(view) {
  currentView = view;
  const meta = VIEW_META[view];
  document.getElementById('view-title').textContent = meta.title;
  document.getElementById('view-eyebrow').textContent = meta.eyebrow;
  const body = document.getElementById('view-body');
  const actions = document.getElementById('view-actions');
  body.innerHTML = '<div class="empty-state">Loading…</div>';
  actions.innerHTML = '';

  try {
    if (view === 'dashboard') await renderDashboard(body, actions);
    else if (view === 'vehicles') await renderVehicles(body, actions);
    else if (view === 'drivers') await renderDrivers(body, actions);
    else if (view === 'trips') await renderTrips(body, actions);
    else if (view === 'maintenance') await renderMaintenance(body, actions);
    else if (view === 'fuel') await renderFuel(body, actions);
    else if (view === 'reports') await renderReports(body, actions);
  } catch (err) {
    body.innerHTML = `<div class="empty-state">${err.message}</div>`;
  }
}

// ---------- Dashboard ----------
async function renderDashboard(body, actions) {
  const [kpi, vehicles] = await Promise.all([api('GET', '/dashboard'), api('GET', '/vehicles')]);
  CACHE.vehicles = vehicles;
  const regions = [...new Set(vehicles.map(v => v.region))];
  const types = [...new Set(vehicles.map(v => v.type))];

  body.innerHTML = `
    <div class="kpi-grid">
      ${kpiCard('Active Vehicles', kpi.activeVehicles)}
      ${kpiCard('Available Vehicles', kpi.availableVehicles, 'teal')}
      ${kpiCard('In Maintenance', kpi.inMaintenance, 'red')}
      ${kpiCard('Active Trips', kpi.activeTrips)}
      ${kpiCard('Pending Trips', kpi.pendingTrips)}
      ${kpiCard('Drivers On Duty', kpi.driversOnDuty)}
      ${kpiCard('Fleet Utilization', kpi.fleetUtilization + '%', 'teal')}
    </div>
    <div class="panel-grid">
      <div class="panel">
        <div class="panel-head"><h3>Vehicle Status Breakdown</h3></div>
        <div class="chart-wrap"><canvas id="util-chart"></canvas></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>Filter Fleet</h3></div>
        <div class="filters">
          <select id="f-type"><option value="">All Types</option>${types.map(t => `<option>${t}</option>`).join('')}</select>
          <select id="f-status"><option value="">All Statuses</option>${['Available','On Trip','In Shop','Retired'].map(s => `<option>${s}</option>`).join('')}</select>
          <select id="f-region"><option value="">All Regions</option>${regions.map(r => `<option>${r}</option>`).join('')}</select>
        </div>
        <div id="filtered-list"></div>
      </div>
    </div>`;

  const counts = { Available: 0, 'On Trip': 0, 'In Shop': 0, Retired: 0 };
  vehicles.forEach(v => counts[v.status]++);
  if (utilChart) utilChart.destroy();
  utilChart = new Chart(document.getElementById('util-chart'), {
    type: 'doughnut',
    data: {
      labels: Object.keys(counts),
      datasets: [{ data: Object.values(counts), backgroundColor: ['#1B998B', '#F2A93B', '#D64545', '#8592A3'], borderWidth: 0 }]
    },
    options: { plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } } }, cutout: '65%' }
  });

  function renderFilteredList() {
    const type = document.getElementById('f-type').value;
    const status = document.getElementById('f-status').value;
    const region = document.getElementById('f-region').value;
    const filtered = vehicles.filter(v => (!type || v.type === type) && (!status || v.status === status) && (!region || v.region === region));
    document.getElementById('filtered-list').innerHTML = filtered.length ? `
      <table><thead><tr><th>Reg No.</th><th>Name</th><th>Status</th></tr></thead>
      <tbody>${filtered.map(v => `<tr class="rail" style="--rail-color:${railColor(v.status)}"><td class="mono">${v.regNumber}</td><td>${v.name}</td><td>${badge(v.status)}</td></tr>`).join('')}</tbody></table>
    ` : `<div class="empty-state">No vehicles match these filters.</div>`;
  }
  ['f-type', 'f-status', 'f-region'].forEach(id => document.getElementById(id).addEventListener('change', renderFilteredList));
  renderFilteredList();
}

function kpiCard(label, value, cls) {
  return `<div class="kpi-card ${cls || ''}"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div></div>`;
}

// ---------- Vehicles ----------
async function renderVehicles(body, actions) {
  const canWrite = ['FleetManager'].includes(ME.role);
  const vehicles = await api('GET', '/vehicles');
  CACHE.vehicles = vehicles;

  if (canWrite) {
    actions.innerHTML = `<button class="btn btn-primary" id="add-vehicle">+ Register Vehicle</button>`;
    document.getElementById('add-vehicle').addEventListener('click', () => openVehicleModal());
  }

  body.innerHTML = `<div class="panel">${tableOrEmpty(vehicles, v => `
    <tr class="rail" style="--rail-color:${railColor(v.status)}">
      <td class="mono">${v.regNumber}</td><td>${v.name}</td><td>${v.type}</td>
      <td>${v.maxLoad} kg</td><td>${v.odometer.toLocaleString()} km</td>
      <td>₹${v.acquisitionCost.toLocaleString()}</td><td>${v.region}</td><td>${badge(v.status)}</td>
      <td class="row-actions">${canWrite ? `
        <button class="btn btn-outline btn-sm" data-edit="${v.id}">Edit</button>
        <button class="btn btn-danger btn-sm" data-del="${v.id}">Delete</button>` : ''}</td>
    </tr>`, ['Reg No.', 'Name', 'Type', 'Max Load', 'Odometer', 'Acq. Cost', 'Region', 'Status', ''])}</div>`;

  if (canWrite) {
    body.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openVehicleModal(vehicles.find(v => v.id == b.dataset.edit))));
    body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Delete this vehicle?')) return;
      try { await api('DELETE', '/vehicles/' + b.dataset.del); toast('Vehicle deleted'); renderView('vehicles'); }
      catch (e) { toast(e.message, true); }
    }));
  }
}

function openVehicleModal(v) {
  openModal(v ? 'Edit Vehicle' : 'Register Vehicle', `
    <div class="field"><label>Registration Number</label><input id="m-reg" value="${v?.regNumber || ''}" placeholder="TN-01-AB-1234"></div>
    <div class="field"><label>Vehicle Name / Model</label><input id="m-name" value="${v?.name || ''}" placeholder="Van-05"></div>
    <div class="field"><label>Type</label>
      <select id="m-type">${['Van','Truck','Mini-Truck','Bus','Trailer'].map(t => `<option ${v?.type===t?'selected':''}>${t}</option>`).join('')}</select></div>
    <div class="field"><label>Max Load Capacity (kg)</label><input id="m-load" type="number" value="${v?.maxLoad || ''}"></div>
    <div class="field"><label>Odometer (km)</label><input id="m-odo" type="number" value="${v?.odometer || 0}"></div>
    <div class="field"><label>Acquisition Cost (₹)</label><input id="m-cost" type="number" value="${v?.acquisitionCost || ''}"></div>
    <div class="field"><label>Region</label><input id="m-region" value="${v?.region || ''}" placeholder="Chennai"></div>
    ${v ? `<div class="field"><label>Status</label>
      <select id="m-status">${['Available','On Trip','In Shop','Retired'].map(s => `<option ${v.status===s?'selected':''}>${s}</option>`).join('')}</select></div>` : ''}
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="m-cancel">Cancel</button>
      <button class="btn btn-primary" id="m-save">${v ? 'Save Changes' : 'Register Vehicle'}</button>
    </div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    const payload = {
      regNumber: document.getElementById('m-reg').value.trim(),
      name: document.getElementById('m-name').value.trim(),
      type: document.getElementById('m-type').value,
      maxLoad: document.getElementById('m-load').value,
      odometer: document.getElementById('m-odo').value,
      acquisitionCost: document.getElementById('m-cost').value,
      region: document.getElementById('m-region').value.trim(),
    };
    if (v) payload.status = document.getElementById('m-status').value;
    try {
      if (v) await api('PUT', '/vehicles/' + v.id, payload);
      else await api('POST', '/vehicles', payload);
      toast(v ? 'Vehicle updated' : 'Vehicle registered');
      closeModal(); renderView('vehicles');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

// ---------- Drivers ----------
async function renderDrivers(body, actions) {
  const canWrite = ['FleetManager', 'SafetyOfficer'].includes(ME.role);
  const drivers = await api('GET', '/drivers');
  CACHE.drivers = drivers;

  if (canWrite) {
    actions.innerHTML = `<button class="btn btn-primary" id="add-driver">+ Add Driver</button>`;
    document.getElementById('add-driver').addEventListener('click', () => openDriverModal());
  }

  body.innerHTML = `<div class="panel">${tableOrEmpty(drivers, d => `
    <tr class="rail" style="--rail-color:${railColor(d.status)}">
      <td>${d.name}</td><td class="mono">${d.licenseNumber}</td><td>${d.licenseCategory}</td>
      <td>${d.licenseExpiry || '—'} ${d.licenseExpired ? '<span class="badge badge-Suspended">Expired</span>' : ''}</td>
      <td>${d.contact}</td><td>${d.safetyScore}</td><td>${badge(d.status)}</td>
      <td class="row-actions">${canWrite ? `<button class="btn btn-outline btn-sm" data-edit="${d.id}">Edit</button>
        <button class="btn btn-danger btn-sm" data-del="${d.id}">Delete</button>` : ''}</td>
    </tr>`, ['Name', 'License No.', 'Category', 'License Expiry', 'Contact', 'Safety Score', 'Status', ''])}</div>`;

  if (canWrite) {
    body.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openDriverModal(drivers.find(d => d.id == b.dataset.edit))));
    body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Delete this driver?')) return;
      try { await api('DELETE', '/drivers/' + b.dataset.del); toast('Driver deleted'); renderView('drivers'); }
      catch (e) { toast(e.message, true); }
    }));
  }
}

function openDriverModal(d) {
  openModal(d ? 'Edit Driver' : 'Add Driver', `
    <div class="field"><label>Name</label><input id="m-name" value="${d?.name || ''}"></div>
    <div class="field"><label>License Number</label><input id="m-lic" value="${d?.licenseNumber || ''}"></div>
    <div class="field"><label>License Category</label>
      <select id="m-cat">${['LMV','HMV','MCWG'].map(c => `<option ${d?.licenseCategory===c?'selected':''}>${c}</option>`).join('')}</select></div>
    <div class="field"><label>License Expiry Date</label><input id="m-exp" type="date" value="${d?.licenseExpiry || ''}"></div>
    <div class="field"><label>Contact Number</label><input id="m-contact" value="${d?.contact || ''}"></div>
    <div class="field"><label>Safety Score (0-100)</label><input id="m-score" type="number" value="${d?.safetyScore ?? 100}"></div>
    ${d ? `<div class="field"><label>Status</label>
      <select id="m-status">${['Available','On Trip','Off Duty','Suspended'].map(s => `<option ${d.status===s?'selected':''}>${s}</option>`).join('')}</select></div>` : ''}
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="m-cancel">Cancel</button>
      <button class="btn btn-primary" id="m-save">${d ? 'Save Changes' : 'Add Driver'}</button>
    </div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    const payload = {
      name: document.getElementById('m-name').value.trim(),
      licenseNumber: document.getElementById('m-lic').value.trim(),
      licenseCategory: document.getElementById('m-cat').value,
      licenseExpiry: document.getElementById('m-exp').value,
      contact: document.getElementById('m-contact').value.trim(),
      safetyScore: document.getElementById('m-score').value,
    };
    if (d) payload.status = document.getElementById('m-status').value;
    try {
      if (d) await api('PUT', '/drivers/' + d.id, payload);
      else await api('POST', '/drivers', payload);
      toast(d ? 'Driver updated' : 'Driver added');
      closeModal(); renderView('drivers');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

// ---------- Trips ----------
async function renderTrips(body, actions) {
  const canWrite = ['FleetManager', 'Driver'].includes(ME.role);
  const [trips, vehicles, drivers] = await Promise.all([api('GET', '/trips'), api('GET', '/vehicles'), api('GET', '/drivers')]);
  CACHE.trips = trips; CACHE.vehicles = vehicles; CACHE.drivers = drivers;
  const vMap = Object.fromEntries(vehicles.map(v => [v.id, v]));
  const dMap = Object.fromEntries(drivers.map(d => [d.id, d]));

  if (canWrite) {
    actions.innerHTML = `<button class="btn btn-primary" id="add-trip">+ Create Trip</button>`;
    document.getElementById('add-trip').addEventListener('click', () => openTripModal(vehicles, drivers));
  }

  body.innerHTML = `<div class="panel">${tableOrEmpty(trips, t => `
    <tr class="rail" style="--rail-color:${railColor(t.status)}">
      <td>${t.source} → ${t.destination}</td>
      <td class="mono">${vMap[t.vehicleId]?.regNumber || '—'}</td>
      <td>${dMap[t.driverId]?.name || '—'}</td>
      <td>${t.cargoWeight} kg</td><td>${t.plannedDistance} km</td>
      <td>${badge(t.status)}</td>
      <td class="row-actions">
        ${canWrite && t.status === 'Draft' ? `<button class="btn btn-teal btn-sm" data-dispatch="${t.id}">Dispatch</button>
          <button class="btn btn-danger btn-sm" data-cancel="${t.id}">Cancel</button>` : ''}
        ${canWrite && t.status === 'Dispatched' ? `<button class="btn btn-teal btn-sm" data-complete="${t.id}">Complete</button>
          <button class="btn btn-danger btn-sm" data-cancel="${t.id}">Cancel</button>` : ''}
      </td>
    </tr>`, ['Route', 'Vehicle', 'Driver', 'Cargo', 'Planned Dist.', 'Status', ''])}</div>`;

  body.querySelectorAll('[data-dispatch]').forEach(b => b.addEventListener('click', async () => {
    try { await api('POST', `/trips/${b.dataset.dispatch}/dispatch`); toast('Trip dispatched'); renderView('trips'); }
    catch (e) { toast(e.message, true); }
  }));
  body.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Cancel this trip?')) return;
    try { await api('POST', `/trips/${b.dataset.cancel}/cancel`); toast('Trip cancelled'); renderView('trips'); }
    catch (e) { toast(e.message, true); }
  }));
  body.querySelectorAll('[data-complete]').forEach(b => b.addEventListener('click', () => openCompleteModal(trips.find(t => t.id == b.dataset.complete), vMap)));
}

function openTripModal(vehicles, drivers) {
  const availVehicles = vehicles.filter(v => v.status === 'Available');
  const availDrivers = drivers.filter(d => d.status === 'Available' && new Date(d.licenseExpiry) >= new Date());
  openModal('Create Trip', `
    <div class="field"><label>Source</label><input id="m-src" placeholder="Chennai Depot"></div>
    <div class="field"><label>Destination</label><input id="m-dst" placeholder="Coimbatore Hub"></div>
    <div class="field"><label>Vehicle (available only)</label>
      <select id="m-veh">${availVehicles.length ? availVehicles.map(v => `<option value="${v.id}">${v.regNumber} — ${v.name} (max ${v.maxLoad}kg)</option>`).join('') : '<option value="">No available vehicles</option>'}</select></div>
    <div class="field"><label>Driver (available &amp; licensed only)</label>
      <select id="m-drv">${availDrivers.length ? availDrivers.map(d => `<option value="${d.id}">${d.name} — ${d.licenseCategory}</option>`).join('') : '<option value="">No eligible drivers</option>'}</select></div>
    <div class="field"><label>Cargo Weight (kg)</label><input id="m-cargo" type="number"></div>
    <div class="field"><label>Planned Distance (km)</label><input id="m-dist" type="number"></div>
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="m-cancel">Cancel</button>
      <button class="btn btn-primary" id="m-save">Create Trip</button>
    </div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    const payload = {
      source: document.getElementById('m-src').value.trim(),
      destination: document.getElementById('m-dst').value.trim(),
      vehicleId: document.getElementById('m-veh').value,
      driverId: document.getElementById('m-drv').value,
      cargoWeight: document.getElementById('m-cargo').value,
      plannedDistance: document.getElementById('m-dist').value,
    };
    try {
      await api('POST', '/trips', payload);
      toast('Trip created as Draft');
      closeModal(); renderView('trips');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

function openCompleteModal(trip, vMap) {
  const vehicle = vMap[trip.vehicleId];
  openModal('Complete Trip', `
    <div class="field"><label>Final Odometer (km)</label><input id="m-odo" type="number" value="${vehicle.odometer + trip.plannedDistance}"></div>
    <div class="field"><label>Fuel Consumed (liters)</label><input id="m-fuel" type="number" value="0"></div>
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="m-cancel">Cancel</button>
      <button class="btn btn-primary" id="m-save">Complete Trip</button>
    </div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    try {
      await api('POST', `/trips/${trip.id}/complete`, {
        finalOdometer: document.getElementById('m-odo').value,
        fuelConsumed: document.getElementById('m-fuel').value
      });
      toast('Trip completed');
      closeModal(); renderView('trips');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

// ---------- Maintenance ----------
async function renderMaintenance(body, actions) {
  const canWrite = ['FleetManager'].includes(ME.role);
  const [logs, vehicles] = await Promise.all([api('GET', '/maintenance'), api('GET', '/vehicles')]);
  CACHE.maintenance = logs; CACHE.vehicles = vehicles;
  const vMap = Object.fromEntries(vehicles.map(v => [v.id, v]));

  if (canWrite) {
    actions.innerHTML = `<button class="btn btn-primary" id="add-maint">+ New Maintenance Record</button>`;
    document.getElementById('add-maint').addEventListener('click', () => openMaintenanceModal(vehicles));
  }

  body.innerHTML = `<div class="panel">${tableOrEmpty(logs, m => `
    <tr class="rail" style="--rail-color:${m.status === 'active' ? 'var(--red)' : 'var(--teal)'}">
      <td class="mono">${vMap[m.vehicleId]?.regNumber || '—'}</td><td>${m.description}</td>
      <td>₹${(m.cost || 0).toLocaleString()}</td>
      <td>${new Date(m.createdAt).toLocaleDateString()}</td>
      <td><span class="badge badge-${m.status}">${m.status === 'active' ? 'Active' : 'Closed'}</span></td>
      <td>${canWrite && m.status === 'active' ? `<button class="btn btn-teal btn-sm" data-close="${m.id}">Close &amp; Release Vehicle</button>` : ''}</td>
    </tr>`, ['Vehicle', 'Description', 'Cost', 'Opened', 'Status', ''])}</div>`;

  body.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', async () => {
    try { await api('POST', `/maintenance/${b.dataset.close}/close`); toast('Maintenance closed — vehicle released'); renderView('maintenance'); }
    catch (e) { toast(e.message, true); }
  }));
}

function openMaintenanceModal(vehicles) {
  const eligible = vehicles.filter(v => v.status !== 'On Trip' && v.status !== 'Retired');
  openModal('New Maintenance Record', `
    <div class="field"><label>Vehicle</label>
      <select id="m-veh">${eligible.map(v => `<option value="${v.id}">${v.regNumber} — ${v.name} (${v.status})</option>`).join('')}</select></div>
    <div class="field"><label>Description</label><input id="m-desc" placeholder="Oil change, tyre replacement…"></div>
    <div class="field"><label>Cost (₹)</label><input id="m-cost" type="number"></div>
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions">
      <button class="btn btn-outline" id="m-cancel">Cancel</button>
      <button class="btn btn-primary" id="m-save">Create Record</button>
    </div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    try {
      await api('POST', '/maintenance', {
        vehicleId: document.getElementById('m-veh').value,
        description: document.getElementById('m-desc').value.trim(),
        cost: document.getElementById('m-cost').value
      });
      toast('Maintenance record created — vehicle moved to In Shop');
      closeModal(); renderView('maintenance');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

// ---------- Fuel & Expenses ----------
async function renderFuel(body, actions) {
  const canWrite = ['FleetManager', 'Driver', 'FinancialAnalyst'].includes(ME.role);
  const [fuel, expenses, vehicles] = await Promise.all([api('GET', '/fuel'), api('GET', '/expenses'), api('GET', '/vehicles')]);
  CACHE.fuel = fuel; CACHE.expenses = expenses; CACHE.vehicles = vehicles;
  const vMap = Object.fromEntries(vehicles.map(v => [v.id, v]));

  if (canWrite) {
    actions.innerHTML = `<button class="btn btn-outline" id="add-expense">+ Log Expense</button>
      <button class="btn btn-primary" id="add-fuel">+ Log Fuel</button>`;
    document.getElementById('add-fuel').addEventListener('click', () => openFuelModal(vehicles));
    document.getElementById('add-expense').addEventListener('click', () => openExpenseModal(vehicles));
  }

  body.innerHTML = `
    <div class="panel-grid">
      <div class="panel">
        <div class="panel-head"><h3>Fuel Logs</h3></div>
        ${tableOrEmpty(fuel, f => `<tr><td class="mono">${vMap[f.vehicleId]?.regNumber || '—'}</td><td>${f.liters} L</td><td>₹${f.cost.toLocaleString()}</td><td>${f.date}</td></tr>`, ['Vehicle', 'Liters', 'Cost', 'Date'])}
      </div>
      <div class="panel">
        <div class="panel-head"><h3>Other Expenses</h3></div>
        ${tableOrEmpty(expenses, e => `<tr><td class="mono">${vMap[e.vehicleId]?.regNumber || '—'}</td><td>${e.type}</td><td>₹${e.amount.toLocaleString()}</td><td>${e.date}</td></tr>`, ['Vehicle', 'Type', 'Amount', 'Date'])}
      </div>
    </div>`;
}

function openFuelModal(vehicles) {
  openModal('Log Fuel', `
    <div class="field"><label>Vehicle</label><select id="m-veh">${vehicles.map(v => `<option value="${v.id}">${v.regNumber} — ${v.name}</option>`).join('')}</select></div>
    <div class="field"><label>Liters</label><input id="m-liters" type="number"></div>
    <div class="field"><label>Cost (₹)</label><input id="m-cost" type="number"></div>
    <div class="field"><label>Date</label><input id="m-date" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions"><button class="btn btn-outline" id="m-cancel">Cancel</button><button class="btn btn-primary" id="m-save">Log Fuel</button></div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    try {
      await api('POST', '/fuel', { vehicleId: document.getElementById('m-veh').value, liters: document.getElementById('m-liters').value, cost: document.getElementById('m-cost').value, date: document.getElementById('m-date').value });
      toast('Fuel log recorded'); closeModal(); renderView('fuel');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

function openExpenseModal(vehicles) {
  openModal('Log Expense', `
    <div class="field"><label>Vehicle</label><select id="m-veh">${vehicles.map(v => `<option value="${v.id}">${v.regNumber} — ${v.name}</option>`).join('')}</select></div>
    <div class="field"><label>Type</label><select id="m-type">${['Toll','Parking','Fine','Insurance','Other'].map(t => `<option>${t}</option>`).join('')}</select></div>
    <div class="field"><label>Amount (₹)</label><input id="m-amount" type="number"></div>
    <div class="field"><label>Date</label><input id="m-date" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
    <div class="field"><label>Description</label><input id="m-desc" placeholder="Optional"></div>
    <div class="field-error" id="m-error"></div>
    <div class="modal-actions"><button class="btn btn-outline" id="m-cancel">Cancel</button><button class="btn btn-primary" id="m-save">Log Expense</button></div>
  `);
  document.getElementById('m-cancel').addEventListener('click', closeModal);
  document.getElementById('m-save').addEventListener('click', async () => {
    try {
      await api('POST', '/expenses', { vehicleId: document.getElementById('m-veh').value, type: document.getElementById('m-type').value, amount: document.getElementById('m-amount').value, date: document.getElementById('m-date').value, description: document.getElementById('m-desc').value });
      toast('Expense recorded'); closeModal(); renderView('fuel');
    } catch (e) { document.getElementById('m-error').textContent = e.message; }
  });
}

// ---------- Reports ----------
async function renderReports(body, actions) {
  const data = await api('GET', '/reports');
  actions.innerHTML = `<button class="btn btn-primary" id="export-csv">Export CSV</button>`;
  document.getElementById('export-csv').addEventListener('click', () => {
    window.open(API + '/reports/export.csv?token=' + TOKEN, '_blank');
  });

  body.innerHTML = `
    <div class="kpi-grid">
      ${kpiCard('Fleet Utilization', data.fleetUtilization + '%', 'teal')}
    </div>
    <div class="panel">
      <div class="panel-head"><h3>Per-Vehicle Financials & Efficiency</h3></div>
      ${tableOrEmpty(data.vehicles, v => `
        <tr>
          <td class="mono">${v.regNumber}</td><td>${v.name}</td>${badgeCell(v.status)}
          <td>${v.totalDistance} km</td><td>${v.fuelEfficiency ?? '—'} km/L</td>
          <td>₹${v.fuelCost.toLocaleString()}</td><td>₹${v.maintenanceCost.toLocaleString()}</td>
          <td>₹${v.otherExpenses.toLocaleString()}</td><td>₹${v.operationalCost.toLocaleString()}</td>
          <td>${v.roiPercent ?? '—'}%</td>
        </tr>`, ['Reg No.', 'Name', 'Status', 'Distance', 'Fuel Eff.', 'Fuel Cost', 'Maint. Cost', 'Other', 'Op. Cost', 'ROI'])}
    </div>
    <p class="locked-note">ROI = (Estimated Revenue − (Maintenance + Fuel + Other)) / Acquisition Cost. Revenue is estimated at ₹25/km on completed trip distance since the platform does not separately capture billed revenue.</p>
  `;
}
function badgeCell(status) { return `<td>${badge(status)}</td>`; }

// ---------- Shared UI helpers ----------
function tableOrEmpty(rows, rowFn, headers) {
  if (!rows.length) return `<div class="empty-state">No records yet.</div>`;
  return `<table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(rowFn).join('')}</tbody></table>`;
}

function openModal(title, bodyHtml) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}
function closeModal() { document.getElementById('modal-backdrop').classList.add('hidden'); }
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') closeModal(); });

tryResume();
