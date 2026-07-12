// TransitOps — Smart Transport Operations Platform
// Zero-dependency Node.js backend (built-in http + fs only).
// Run with: node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const url = require('url');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- Persistence ----------
function loadDB() {
  if (fs.existsSync(DB_FILE)) {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  }
  return seedDB();
}

function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function nextId(collection) {
  return collection.length ? Math.max(...collection.map(x => x.id)) + 1 : 1;
}

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(check));
}

// ---------- Seed data ----------
function seedDB() {
  const now = new Date().toISOString();
  const data = {
    users: [
      { id: 1, name: 'Priya Fleet', email: 'fleet@transitops.com', password: hashPassword('password123'), role: 'FleetManager' },
      { id: 2, name: 'Arjun Driver', email: 'driver@transitops.com', password: hashPassword('password123'), role: 'Driver' },
      { id: 3, name: 'Meera Safety', email: 'safety@transitops.com', password: hashPassword('password123'), role: 'SafetyOfficer' },
      { id: 4, name: 'Kabir Finance', email: 'finance@transitops.com', password: hashPassword('password123'), role: 'FinancialAnalyst' },
    ],
    vehicles: [
      { id: 1, regNumber: 'TN-01-AB-1234', name: 'Van-05', type: 'Van', maxLoad: 500, odometer: 12500, acquisitionCost: 850000, status: 'Available', region: 'Chennai' },
      { id: 2, regNumber: 'TN-02-CD-5678', name: 'Truck-11', type: 'Truck', maxLoad: 3000, odometer: 45210, acquisitionCost: 2200000, status: 'Available', region: 'Coimbatore' },
      { id: 3, regNumber: 'TN-03-EF-9012', name: 'Mini-Truck-02', type: 'Mini-Truck', maxLoad: 1200, odometer: 8900, acquisitionCost: 1100000, status: 'In Shop', region: 'Chennai' },
      { id: 4, regNumber: 'TN-04-GH-3456', name: 'Van-09', type: 'Van', maxLoad: 600, odometer: 30210, acquisitionCost: 900000, status: 'Retired', region: 'Madurai' },
    ],
    drivers: [
      { id: 1, name: 'Alex Kumar', licenseNumber: 'DL-TN-000123', licenseCategory: 'LMV', licenseExpiry: '2027-05-01', contact: '9000000001', safetyScore: 92, status: 'Available' },
      { id: 2, name: 'Ravi Shankar', licenseNumber: 'DL-TN-000456', licenseCategory: 'HMV', licenseExpiry: '2025-01-01', contact: '9000000002', safetyScore: 78, status: 'Available' },
      { id: 3, name: 'Suresh Babu', licenseNumber: 'DL-TN-000789', licenseCategory: 'HMV', licenseExpiry: '2026-11-11', contact: '9000000003', safetyScore: 88, status: 'Suspended' },
    ],
    trips: [],
    maintenanceLogs: [
      { id: 1, vehicleId: 3, description: 'Brake pad replacement', cost: 4500, status: 'active', createdAt: now, closedAt: null },
    ],
    fuelLogs: [],
    expenses: [],
    sessions: {},
    meta: { nextTripId: 1 }
  };
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
  return data;
}

let db = loadDB();

// ---------- RBAC ----------
// Roles: FleetManager, Driver, SafetyOfficer, FinancialAnalyst
const PERMISSIONS = {
  FleetManager: ['vehicles:write', 'vehicles:read', 'drivers:read', 'drivers:write', 'trips:read', 'trips:write', 'maintenance:read', 'maintenance:write', 'fuel:read', 'fuel:write', 'expenses:read', 'expenses:write', 'reports:read', 'dashboard:read'],
  Driver: ['vehicles:read', 'drivers:read', 'trips:read', 'trips:write', 'fuel:read', 'fuel:write', 'dashboard:read'],
  SafetyOfficer: ['drivers:read', 'drivers:write', 'vehicles:read', 'trips:read', 'dashboard:read', 'reports:read'],
  FinancialAnalyst: ['expenses:read', 'expenses:write', 'fuel:read', 'maintenance:read', 'reports:read', 'dashboard:read', 'vehicles:read', 'drivers:read', 'trips:read'],
};

function can(role, perm) {
  return PERMISSIONS[role] && PERMISSIONS[role].includes(perm);
}

// ---------- Helpers ----------
function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch (e) { resolve({}); }
    });
  });
}

function getToken(req) {
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7);
  const parsed = url.parse(req.url, true);
  if (parsed.query && parsed.query.token) return parsed.query.token;
  return null;
}

function getUser(req) {
  const token = getToken(req);
  if (!token || !db.sessions[token]) return null;
  const userId = db.sessions[token];
  return db.users.find(u => u.id === userId) || null;
}

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

function isLicenseExpired(driver) {
  return new Date(driver.licenseExpiry) < new Date();
}

function vehicleCost(vehicleId) {
  const fuel = db.fuelLogs.filter(f => f.vehicleId === vehicleId).reduce((s, f) => s + f.cost, 0);
  const maint = db.maintenanceLogs.filter(m => m.vehicleId === vehicleId).reduce((s, m) => s + (m.cost || 0), 0);
  const expenses = db.expenses.filter(e => e.vehicleId === vehicleId).reduce((s, e) => s + e.amount, 0);
  return { fuel, maintenance: maint, expenses, total: fuel + maint + expenses };
}

// ---------- Route handlers ----------
const routes = [];
function route(method, pattern, permission, handler) {
  routes.push({ method, pattern, permission, handler });
}

function matchRoute(method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const parts = r.pattern.split('/').filter(Boolean);
    const pparts = pathname.split('/').filter(Boolean);
    if (parts.length !== pparts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(':')) params[parts[i].slice(1)] = pparts[i];
      else if (parts[i] !== pparts[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

// ---- Auth ----
route('POST', '/api/auth/login', null, async (req, res, params, body) => {
  const { email, password } = body;
  const u = db.users.find(x => x.email === email);
  if (!u || !verifyPassword(password || '', u.password)) {
    return sendJSON(res, 401, { error: 'Invalid email or password' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = u.id;
  saveDB();
  sendJSON(res, 200, { token, user: publicUser(u) });
});

route('POST', '/api/auth/logout', null, async (req, res, params, body, user, token) => {
  delete db.sessions[token];
  saveDB();
  sendJSON(res, 200, { ok: true });
});

route('GET', '/api/auth/me', null, async (req, res, params, body, user) => {
  sendJSON(res, 200, { user: publicUser(user) });
});

// ---- Dashboard ----
route('GET', '/api/dashboard', 'dashboard:read', async (req, res) => {
  const vehicles = db.vehicles;
  const activeVehicles = vehicles.filter(v => v.status !== 'Retired').length;
  const availableVehicles = vehicles.filter(v => v.status === 'Available').length;
  const inMaintenance = vehicles.filter(v => v.status === 'In Shop').length;
  const activeTrips = db.trips.filter(t => t.status === 'Dispatched').length;
  const pendingTrips = db.trips.filter(t => t.status === 'Draft').length;
  const driversOnDuty = db.drivers.filter(d => d.status === 'On Trip').length;
  const onTripVehicles = vehicles.filter(v => v.status === 'On Trip').length;
  const utilization = activeVehicles ? Math.round((onTripVehicles / activeVehicles) * 100) : 0;
  sendJSON(res, 200, {
    activeVehicles, availableVehicles, inMaintenance, activeTrips, pendingTrips,
    driversOnDuty, fleetUtilization: utilization
  });
});

// ---- Vehicles ----
route('GET', '/api/vehicles', 'vehicles:read', async (req, res) => {
  sendJSON(res, 200, db.vehicles);
});

route('POST', '/api/vehicles', 'vehicles:write', async (req, res, params, body) => {
  const { regNumber, name, type, maxLoad, odometer, acquisitionCost, region } = body;
  if (!regNumber || !name) return sendJSON(res, 400, { error: 'regNumber and name are required' });
  if (db.vehicles.some(v => v.regNumber.toLowerCase() === regNumber.toLowerCase())) {
    return sendJSON(res, 409, { error: 'Registration number must be unique' });
  }
  const v = {
    id: nextId(db.vehicles), regNumber, name, type: type || 'Van',
    maxLoad: Number(maxLoad) || 0, odometer: Number(odometer) || 0,
    acquisitionCost: Number(acquisitionCost) || 0, status: 'Available', region: region || 'Unassigned'
  };
  db.vehicles.push(v);
  saveDB();
  sendJSON(res, 201, v);
});

route('PUT', '/api/vehicles/:id', 'vehicles:write', async (req, res, params, body) => {
  const v = db.vehicles.find(x => x.id === Number(params.id));
  if (!v) return sendJSON(res, 404, { error: 'Vehicle not found' });
  if (body.regNumber && db.vehicles.some(x => x.id !== v.id && x.regNumber.toLowerCase() === body.regNumber.toLowerCase())) {
    return sendJSON(res, 409, { error: 'Registration number must be unique' });
  }
  Object.assign(v, body, { id: v.id });
  saveDB();
  sendJSON(res, 200, v);
});

route('DELETE', '/api/vehicles/:id', 'vehicles:write', async (req, res, params) => {
  const idx = db.vehicles.findIndex(x => x.id === Number(params.id));
  if (idx === -1) return sendJSON(res, 404, { error: 'Vehicle not found' });
  db.vehicles.splice(idx, 1);
  saveDB();
  sendJSON(res, 200, { ok: true });
});

// ---- Drivers ----
route('GET', '/api/drivers', 'drivers:read', async (req, res) => {
  sendJSON(res, 200, db.drivers.map(d => ({ ...d, licenseExpired: isLicenseExpired(d) })));
});

route('POST', '/api/drivers', 'drivers:write', async (req, res, params, body) => {
  const { name, licenseNumber, licenseCategory, licenseExpiry, contact, safetyScore } = body;
  if (!name || !licenseNumber) return sendJSON(res, 400, { error: 'name and licenseNumber are required' });
  const d = {
    id: nextId(db.drivers), name, licenseNumber, licenseCategory: licenseCategory || 'LMV',
    licenseExpiry: licenseExpiry || null, contact: contact || '', safetyScore: Number(safetyScore) || 100,
    status: 'Available'
  };
  db.drivers.push(d);
  saveDB();
  sendJSON(res, 201, d);
});

route('PUT', '/api/drivers/:id', 'drivers:write', async (req, res, params, body) => {
  const d = db.drivers.find(x => x.id === Number(params.id));
  if (!d) return sendJSON(res, 404, { error: 'Driver not found' });
  Object.assign(d, body, { id: d.id });
  saveDB();
  sendJSON(res, 200, d);
});

route('DELETE', '/api/drivers/:id', 'drivers:write', async (req, res, params) => {
  const idx = db.drivers.findIndex(x => x.id === Number(params.id));
  if (idx === -1) return sendJSON(res, 404, { error: 'Driver not found' });
  db.drivers.splice(idx, 1);
  saveDB();
  sendJSON(res, 200, { ok: true });
});

// ---- Trips ----
route('GET', '/api/trips', 'trips:read', async (req, res) => {
  sendJSON(res, 200, db.trips);
});

route('POST', '/api/trips', 'trips:write', async (req, res, params, body) => {
  const { source, destination, vehicleId, driverId, cargoWeight, plannedDistance } = body;
  const vehicle = db.vehicles.find(v => v.id === Number(vehicleId));
  const driver = db.drivers.find(d => d.id === Number(driverId));
  if (!source || !destination) return sendJSON(res, 400, { error: 'source and destination are required' });
  if (!vehicle) return sendJSON(res, 400, { error: 'Vehicle not found' });
  if (!driver) return sendJSON(res, 400, { error: 'Driver not found' });
  if (vehicle.status === 'Retired' || vehicle.status === 'In Shop') {
    return sendJSON(res, 422, { error: 'Retired or In Shop vehicles cannot be dispatched' });
  }
  if (driver.status === 'Suspended' || isLicenseExpired(driver)) {
    return sendJSON(res, 422, { error: 'Driver has an expired license or is suspended' });
  }
  if (vehicle.status === 'On Trip' || driver.status === 'On Trip') {
    return sendJSON(res, 422, { error: 'Vehicle or driver is already assigned to another trip' });
  }
  if (Number(cargoWeight) > vehicle.maxLoad) {
    return sendJSON(res, 422, { error: `Cargo weight (${cargoWeight}kg) exceeds vehicle max load (${vehicle.maxLoad}kg)` });
  }
  const trip = {
    id: nextId(db.trips), source, destination, vehicleId: vehicle.id, driverId: driver.id,
    cargoWeight: Number(cargoWeight), plannedDistance: Number(plannedDistance) || 0,
    status: 'Draft', createdAt: new Date().toISOString(), finalOdometer: null, fuelConsumed: null
  };
  db.trips.push(trip);
  saveDB();
  sendJSON(res, 201, trip);
});

route('POST', '/api/trips/:id/dispatch', 'trips:write', async (req, res, params) => {
  const trip = db.trips.find(t => t.id === Number(params.id));
  if (!trip) return sendJSON(res, 404, { error: 'Trip not found' });
  if (trip.status !== 'Draft') return sendJSON(res, 422, { error: 'Only Draft trips can be dispatched' });
  const vehicle = db.vehicles.find(v => v.id === trip.vehicleId);
  const driver = db.drivers.find(d => d.id === trip.driverId);
  if (vehicle.status !== 'Available' || driver.status !== 'Available') {
    return sendJSON(res, 422, { error: 'Vehicle or driver is no longer available' });
  }
  trip.status = 'Dispatched';
  vehicle.status = 'On Trip';
  driver.status = 'On Trip';
  saveDB();
  sendJSON(res, 200, trip);
});

route('POST', '/api/trips/:id/complete', 'trips:write', async (req, res, params, body) => {
  const trip = db.trips.find(t => t.id === Number(params.id));
  if (!trip) return sendJSON(res, 404, { error: 'Trip not found' });
  if (trip.status !== 'Dispatched') return sendJSON(res, 422, { error: 'Only Dispatched trips can be completed' });
  const vehicle = db.vehicles.find(v => v.id === trip.vehicleId);
  const driver = db.drivers.find(d => d.id === trip.driverId);
  const { finalOdometer, fuelConsumed } = body;
  trip.status = 'Completed';
  trip.finalOdometer = Number(finalOdometer) || vehicle.odometer;
  trip.fuelConsumed = Number(fuelConsumed) || 0;
  if (trip.finalOdometer > vehicle.odometer) vehicle.odometer = trip.finalOdometer;
  vehicle.status = 'Available';
  driver.status = 'Available';
  if (trip.fuelConsumed > 0) {
    db.fuelLogs.push({
      id: nextId(db.fuelLogs), vehicleId: vehicle.id, liters: trip.fuelConsumed,
      cost: Math.round(trip.fuelConsumed * 100), date: new Date().toISOString().slice(0, 10),
      tripId: trip.id
    });
  }
  saveDB();
  sendJSON(res, 200, trip);
});

route('POST', '/api/trips/:id/cancel', 'trips:write', async (req, res, params) => {
  const trip = db.trips.find(t => t.id === Number(params.id));
  if (!trip) return sendJSON(res, 404, { error: 'Trip not found' });
  if (!['Draft', 'Dispatched'].includes(trip.status)) return sendJSON(res, 422, { error: 'Trip cannot be cancelled from its current state' });
  const wasDispatched = trip.status === 'Dispatched';
  trip.status = 'Cancelled';
  if (wasDispatched) {
    const vehicle = db.vehicles.find(v => v.id === trip.vehicleId);
    const driver = db.drivers.find(d => d.id === trip.driverId);
    vehicle.status = 'Available';
    driver.status = 'Available';
  }
  saveDB();
  sendJSON(res, 200, trip);
});

// ---- Maintenance ----
route('GET', '/api/maintenance', 'maintenance:read', async (req, res) => {
  sendJSON(res, 200, db.maintenanceLogs);
});

route('POST', '/api/maintenance', 'maintenance:write', async (req, res, params, body) => {
  const { vehicleId, description, cost } = body;
  const vehicle = db.vehicles.find(v => v.id === Number(vehicleId));
  if (!vehicle) return sendJSON(res, 400, { error: 'Vehicle not found' });
  if (vehicle.status === 'On Trip') return sendJSON(res, 422, { error: 'Vehicle currently On Trip cannot enter maintenance' });
  const rec = {
    id: nextId(db.maintenanceLogs), vehicleId: vehicle.id, description: description || 'Maintenance',
    cost: Number(cost) || 0, status: 'active', createdAt: new Date().toISOString(), closedAt: null
  };
  db.maintenanceLogs.push(rec);
  vehicle.status = 'In Shop';
  saveDB();
  sendJSON(res, 201, rec);
});

route('POST', '/api/maintenance/:id/close', 'maintenance:write', async (req, res, params) => {
  const rec = db.maintenanceLogs.find(m => m.id === Number(params.id));
  if (!rec) return sendJSON(res, 404, { error: 'Maintenance record not found' });
  if (rec.status === 'closed') return sendJSON(res, 422, { error: 'Already closed' });
  rec.status = 'closed';
  rec.closedAt = new Date().toISOString();
  const vehicle = db.vehicles.find(v => v.id === rec.vehicleId);
  const stillActive = db.maintenanceLogs.some(m => m.vehicleId === vehicle.id && m.status === 'active');
  if (vehicle.status !== 'Retired' && !stillActive) vehicle.status = 'Available';
  saveDB();
  sendJSON(res, 200, rec);
});

// ---- Fuel logs ----
route('GET', '/api/fuel', 'fuel:read', async (req, res) => {
  sendJSON(res, 200, db.fuelLogs);
});

route('POST', '/api/fuel', 'fuel:write', async (req, res, params, body) => {
  const { vehicleId, liters, cost, date } = body;
  if (!db.vehicles.find(v => v.id === Number(vehicleId))) return sendJSON(res, 400, { error: 'Vehicle not found' });
  const rec = { id: nextId(db.fuelLogs), vehicleId: Number(vehicleId), liters: Number(liters) || 0, cost: Number(cost) || 0, date: date || new Date().toISOString().slice(0, 10) };
  db.fuelLogs.push(rec);
  saveDB();
  sendJSON(res, 201, rec);
});

// ---- Expenses ----
route('GET', '/api/expenses', 'expenses:read', async (req, res) => {
  sendJSON(res, 200, db.expenses);
});

route('POST', '/api/expenses', 'expenses:write', async (req, res, params, body) => {
  const { vehicleId, type, amount, date, description } = body;
  if (!db.vehicles.find(v => v.id === Number(vehicleId))) return sendJSON(res, 400, { error: 'Vehicle not found' });
  const rec = { id: nextId(db.expenses), vehicleId: Number(vehicleId), type: type || 'Toll', amount: Number(amount) || 0, date: date || new Date().toISOString().slice(0, 10), description: description || '' };
  db.expenses.push(rec);
  saveDB();
  sendJSON(res, 201, rec);
});

// ---- Reports ----
route('GET', '/api/reports', 'reports:read', async (req, res) => {
  const rows = db.vehicles.map(v => {
    const costs = vehicleCost(v.id);
    const completedTrips = db.trips.filter(t => t.vehicleId === v.id && t.status === 'Completed');
    const totalDistance = completedTrips.reduce((s, t) => s + (t.finalOdometer && t.plannedDistance ? t.plannedDistance : 0), 0);
    const totalFuel = db.fuelLogs.filter(f => f.vehicleId === v.id).reduce((s, f) => s + f.liters, 0);
    const fuelEfficiency = totalFuel > 0 ? +(totalDistance / totalFuel).toFixed(2) : null;
    // Revenue is not directly modeled in the spec; approximate as a per-km rate against planned distance of completed trips.
    const revenue = totalDistance * 25; // ₹25/km assumed billing rate
    const roi = v.acquisitionCost > 0 ? +(((revenue - costs.total) / v.acquisitionCost) * 100).toFixed(2) : null;
    return {
      vehicleId: v.id, regNumber: v.regNumber, name: v.name, status: v.status,
      totalDistance, totalFuelLiters: totalFuel, fuelEfficiency,
      fuelCost: costs.fuel, maintenanceCost: costs.maintenance, otherExpenses: costs.expenses,
      operationalCost: costs.total, estimatedRevenue: revenue, roiPercent: roi
    };
  });
  const activeVehicles = db.vehicles.filter(v => v.status !== 'Retired').length;
  const onTrip = db.vehicles.filter(v => v.status === 'On Trip').length;
  sendJSON(res, 200, {
    fleetUtilization: activeVehicles ? Math.round((onTrip / activeVehicles) * 100) : 0,
    vehicles: rows
  });
});

route('GET', '/api/reports/export.csv', 'reports:read', async (req, res) => {
  const data = await new Promise(resolve => {
    const rows = db.vehicles.map(v => {
      const costs = vehicleCost(v.id);
      const completedTrips = db.trips.filter(t => t.vehicleId === v.id && t.status === 'Completed');
      const totalDistance = completedTrips.reduce((s, t) => s + (t.plannedDistance || 0), 0);
      const totalFuel = db.fuelLogs.filter(f => f.vehicleId === v.id).reduce((s, f) => s + f.liters, 0);
      const fuelEfficiency = totalFuel > 0 ? (totalDistance / totalFuel).toFixed(2) : '';
      const revenue = totalDistance * 25;
      const roi = v.acquisitionCost > 0 ? (((revenue - costs.total) / v.acquisitionCost) * 100).toFixed(2) : '';
      return [v.regNumber, v.name, v.status, totalDistance, totalFuel, fuelEfficiency, costs.fuel, costs.maintenance, costs.expenses, costs.total, revenue, roi];
    });
    resolve(rows);
  });
  const header = ['RegNumber', 'VehicleName', 'Status', 'TotalDistanceKm', 'TotalFuelLiters', 'FuelEfficiencyKmPerL', 'FuelCost', 'MaintenanceCost', 'OtherExpenses', 'OperationalCost', 'EstimatedRevenue', 'ROIPercent'];
  const csv = [header.join(','), ...data.map(r => r.join(','))].join('\n');
  res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="transitops_report.csv"' });
  res.end(csv);
});

// ---------- Static file serving ----------
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function serveStatic(req, res, pathname) {
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (pathname !== '/' && !path.extname(pathname)) {
        return serveStatic(req, res, '/'); // SPA fallback
      }
      res.writeHead(404); return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  if (!pathname.startsWith('/api/')) {
    return serveStatic(req, res, pathname);
  }

  const match = matchRoute(req.method, pathname);
  if (!match) return sendJSON(res, 404, { error: 'Not found' });

  const { route: r, params } = match;
  const body = ['POST', 'PUT'].includes(req.method) ? await parseBody(req) : {};

  // Public routes (no auth)
  if (r.permission === null) {
    return r.handler(req, res, params, body);
  }

  const user = getUser(req);
  if (!user) return sendJSON(res, 401, { error: 'Authentication required' });
  if (!can(user.role, r.permission)) return sendJSON(res, 403, { error: `Role '${user.role}' lacks permission '${r.permission}'` });

  return r.handler(req, res, params, body, user, getToken(req));
});

server.listen(PORT, () => {
  console.log(`TransitOps server running at http://localhost:${PORT}`);
  console.log(`Demo logins (password: password123):`);
  console.log(`  fleet@transitops.com    -> Fleet Manager`);
  console.log(`  driver@transitops.com   -> Driver`);
  console.log(`  safety@transitops.com   -> Safety Officer`);
  console.log(`  finance@transitops.com  -> Financial Analyst`);
});
