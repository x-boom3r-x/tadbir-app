export type Role = 'admin' | 'gerant' | 'commercial' | 'livreur' | 'employe';

export type ModuleKey =
  | 'dashboard'
  | 'tasks'
  | 'employees'
  | 'clients'
  | 'suppliers'
  | 'products'
  | 'orders'
  | 'quotes'
  | 'deliveries'
  | 'routes'
  | 'settings'
  | 'sync';

export type Permissions = Record<string, Record<string, boolean>>;

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  employeeId: string | null;
  employeeName: string | null;
  initials: string;
};

export type Settings = {
  companyName: string;
  companyLegalName: string;
  companySlogan: string;
  companyAddress: string;
  companyCity: string;
  companyPostalCode: string;
  companyCountry: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyTaxId: string;
  companyRc: string;
  invoiceFooter: string;
  currency: string;
  timezone: string;
  workStart: string;
  workEnd: string;
  workDays: number[];
  defaultVehicle: string;
  deliverySlotMinutes: number;
  vehicles: string[];
  taskThresholdYellowDays: number;
  taskThresholdOrangeDays: number;
  osrmBaseUrl: string;
  geocodeBaseUrl: string;
  trafficProfile: 'urbain' | 'mixte' | 'route';
  trafficPeakFactor: number;
  depotAddress: string;
  depotLat: number | null;
  depotLng: number | null;
  syncAutoEnabled: boolean;
  syncIntervalMinutes: number;
  sheetsMirrorEnabled: boolean;
  lastMirrorAt?: string | null;
  sheetsConnectorUrl?: string;
  sheetsConnectorTokenMasked?: string;
  sheetsConnectorConfigured?: boolean;
  lastSyncAt?: string | null;
};

export type Invitation = {
  id: string;
  token: string;
  email: string;
  role: Role;
  employeeId: string | null;
  employeeName: string | null;
  createdByName: string | null;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  state: 'active' | 'utilisee' | 'expiree' | 'revoquee';
  link: string;
};

export type TrafficIncident = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radiusM: number;
  delayMin: number;
  activeFrom: string | null;
  activeTo: string | null;
  active: number;
  createdAt: string;
};

export type GeoPoint = { id: string; code: string; name: string; city: string | null; lat: number; lng: number };

export type DistanceMatrix = {
  points: GeoPoint[];
  haversineKm: number[][];
  distanceKm: number[][];
  durationMin: number[][] | null;
  source: string;
};

export type Employee = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  role: Role;
  managerId: string | null;
  status: 'actif' | 'absent' | 'desactive';
  hireDate: string | null;
  address: string | null;
  name: string;
  initials: string;
  managerName: string | null;
  createdAt?: string;
  openTasks?: number;
  openDeliveries?: number;
  hasAccount?: boolean;
};

export type Client = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  area: string | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  email: string | null;
  contactName: string | null;
  salesRepId: string | null;
  salesRepName?: string | null;
  notes: string | null;
  ordersCount?: number;
  createdAt?: string;
};

export type Supplier = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  area: string | null;
  phone: string | null;
  email: string | null;
  contactName: string | null;
  notes: string | null;
};

export type Product = {
  id: string;
  reference: string;
  name: string;
  unit: string;
  price: number;
  vatRate: number;
  description?: string | null;
};

export type OrderLine = {
  id?: string;
  productId?: string | null;
  reference?: string | null;
  label: string;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  vatRate: number;
};

export type OrderStatus =
  | 'brouillon'
  | 'a_valider'
  | 'validee'
  | 'en_preparation'
  | 'a_livrer'
  | 'partiellement_livree'
  | 'livree'
  | 'annulee';

export type Order = {
  id: string;
  number: string;
  clientId: string;
  clientName?: string;
  client?: Client;
  clientCode?: string;
  city?: string;
  salesRepId: string | null;
  salesRepName?: string | null;
  orderDate: string;
  expectedDate: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  status: OrderStatus;
  statusLabel?: string;
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  validatedAt: string | null;
  lines?: OrderLine[];
  deliveries?: Delivery[];
  createdAt: string;
  updatedAt: string;
  version: number;
};

export type QuoteStatus = 'brouillon' | 'envoye' | 'accepte' | 'refuse' | 'expire' | 'converti';

export type Quote = {
  id: string;
  number: string;
  clientId: string;
  clientName?: string;
  city?: string;
  client?: Client;
  salesRepId: string | null;
  salesRepName?: string | null;
  quoteDate: string;
  validUntil: string | null;
  terms: string | null;
  notes: string | null;
  status: QuoteStatus;
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  convertedOrderId: string | null;
  expired?: boolean;
  lines?: OrderLine[];
  order?: { id: string; number: string; status: string } | null;
};

export type DeliveryStatus =
  | 'a_planifier'
  | 'planifiee'
  | 'en_cours'
  | 'livree'
  | 'echec'
  | 'reportee'
  | 'annulee';

export type Delivery = {
  id: string;
  number: string;
  orderId: string | null;
  orderNumber?: string | null;
  clientId: string | null;
  clientName?: string;
  city?: string;
  address: string | null;
  contact: string | null;
  phone: string | null;
  plannedDate: string | null;
  slot: string | null;
  driverId: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  vehicle: string | null;
  instructions: string | null;
  status: DeliveryStatus;
  statusLabel?: string;
  deliveredAt: string | null;
  receiverName: string | null;
  comment: string | null;
  failureReason: string | null;
  position: number;
  lines?: { id: string; label: string; unit: string | null; quantity: number }[];
  orderStatus?: string | null;
};

export type RouteStop = {
  id: string;
  routeId: string;
  deliveryId: string;
  position: number;
  eta: string | null;
  distanceKm: number | null;
  deliveryNumber: string;
  deliveryStatus: DeliveryStatus;
  address: string | null;
  slot: string | null;
  plannedDate: string | null;
  contact: string | null;
  phone: string | null;
  clientName: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
};

export type RoutePlan = {
  id: string;
  number: string;
  name: string | null;
  date: string;
  startAddress: string | null;
  startLat: number | null;
  startLng: number | null;
  vehicle: string | null;
  driverId: string | null;
  driverName?: string | null;
  workStart: string | null;
  workEnd: string | null;
  status: string;
  distanceKm: number | null;
  durationMin: number | null;
  optimizedAt: string | null;
  optimizationSource: string | null;
  stops?: RouteStop[];
  stopsCount?: number;
};

export type TaskStatus = 'a_faire' | 'en_cours' | 'en_revue' | 'terminee';
export type TaskPriority = 'basse' | 'normale' | 'haute' | 'urgente';

export type Task = {
  id: string;
  title: string;
  description: string | null;
  assigneeId: string | null;
  assigneeName?: string | null;
  assigneeInitials?: string | null;
  collaboratorIds?: string[];
  collaborators?: { id: string; name: string; initials: string }[];
  dueDate: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  category: string | null;
  createdBy: string | null;
  completedAt: string | null;
  position?: number;
  deadlineState?: 'done' | 'late' | 'orange' | 'yellow' | 'green';
  createdAt?: string;
  updatedAt?: string;
  comments?: { id: string; body: string; authorName: string; authorInitials: string; createdAt: string }[];
  history?: { id: string; field: string; oldValue: string | null; newValue: string | null; actorName: string; createdAt: string }[];
};

export type Notification = {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type Dashboard = {
  thresholds: { yellow: number; orange: number };
  counts: Record<string, number>;
  lists: Record<string, any[]>;
  recent: { id: string; at: string; action: string; entity: string; entityId: string | null; detail: string | null }[];
  employeeCompare: {
    id: string;
    firstName: string;
    lastName: string;
    jobTitle: string | null;
    status: string;
    tasksTotal: number;
    tasksDone: number;
    tasksLate: number;
    tasksRate: number;
    deliveriesDone: number;
    deliveriesFailed: number;
    ordersCount: number;
    revenueHt: number;
  }[];
};

export type Lookups = {
  employees: { id: string; name: string; initials: string; role: Role; jobTitle: string | null; status: string }[];
  clients: { id: string; code: string; name: string; city: string | null; address: string | null; lat: number | null; lng: number | null }[];
  products: { id: string; reference: string; name: string; unit: string; price: number; vatRate: number }[];
  vehicles: string[];
  vehicleProfiles: { key: string; label: string; congestion: number; base: number }[];
  depots: { address: string; lat: number; lng: number }[];
  currency: string;
  currentUser: User;
};

export type SyncSheet = {
  key: string;
  label: string;
  columns: string[];
  count: number;
};

export type SyncJournalEntry = {
  id: string;
  at: string;
  direction: string;
  entity: string;
  mode: string;
  status: string;
  readCount: number;
  writtenCount: number;
  conflictCount: number;
  errorCount: number;
  message: string | null;
};

export type Prefs = {
  moduleOrder: string[];
  widgets: { id: string; span: number; height: number }[];
  sidebarCollapsed: boolean;
};

export type MeResponse = {
  user: User;
  permissions: Permissions;
  settings: Settings;
};
