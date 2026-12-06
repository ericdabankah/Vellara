export type BusinessTypeKey =
  | "hotel"
  | "real_estate"
  | "restaurant"
  | "retail"
  | "beauty"
  | "appointments"
  | "company";

export type TemplateLaunchState = "live" | "foundation" | "planned";

export type BusinessTemplate = {
  key: BusinessTypeKey;
  moduleKey: string | null;
  label: string;
  shortLabel: string;
  description: string;
  launchState: TemplateLaunchState;
  navigation: readonly string[];
  coreRecords: readonly string[];
  workflows: readonly string[];
  receptionistSkills: readonly string[];
};

export const BUSINESS_TEMPLATES: Record<BusinessTypeKey, BusinessTemplate> = {
  hotel: {
    key: "hotel",
    moduleKey: "hospitality",
    label: "Hotel / Hospitality",
    shortLabel: "Hospitality",
    description: "Manage stays, rooms, guests and the front desk.",
    launchState: "live",
    navigation: ["Overview", "Front Desk", "Bookings", "Guests", "Properties", "AI Receptionist", "Reports"],
    coreRecords: ["Properties", "Rooms", "Guests", "Reservations", "Folios", "Receipts"],
    workflows: ["Reservations", "Check-in", "Room allocation", "Checkout", "Guest receipts", "Housekeeping"],
    receptionistSkills: ["Availability enquiries", "Reservation requests", "Guest FAQs", "Check-in guidance", "Checkout support"],
  },
  real_estate: {
    key: "real_estate",
    moduleKey: "real_estate",
    label: "Real Estate",
    shortLabel: "Real Estate",
    description: "Manage property listings, enquiries, clients and viewings.",
    launchState: "foundation",
    navigation: ["Overview", "Listings", "Enquiries", "Viewings", "Clients", "Agents", "AI Receptionist", "Reports"],
    coreRecords: ["Properties", "Listings", "Units", "Clients", "Enquiries", "Viewings"],
    workflows: ["Listing publication", "Lead capture", "Viewing scheduling", "Client follow-up", "Offer tracking"],
    receptionistSkills: ["Listing enquiries", "Property matching", "Viewing requests", "Lead qualification"],
  },
  restaurant: {
    key: "restaurant",
    moduleKey: "restaurant",
    label: "Restaurant / Food Service",
    shortLabel: "Restaurant",
    description: "Manage tables, menus, orders, reservations and customers.",
    launchState: "planned",
    navigation: ["Overview", "Tables", "Reservations", "Orders", "Menu", "Customers", "AI Receptionist", "Reports"],
    coreRecords: ["Tables", "Menus", "Menu items", "Orders", "Reservations", "Customers"],
    workflows: ["Table reservations", "Order capture", "Order status", "Menu updates", "Payments and receipts"],
    receptionistSkills: ["Menu questions", "Table availability", "Order capture", "Order updates", "Opening hours"],
  },
  retail: {
    key: "retail",
    moduleKey: "retail",
    label: "Retail / Shops",
    shortLabel: "Retail",
    description: "Manage products, stock, customer orders and sales.",
    launchState: "planned",
    navigation: ["Overview", "Products", "Inventory", "Orders", "Customers", "Sales", "AI Receptionist", "Reports"],
    coreRecords: ["Products", "Variants", "Stock locations", "Inventory movements", "Orders", "Customers"],
    workflows: ["Product catalogue", "Stock control", "Order fulfilment", "Returns", "Sales reporting"],
    receptionistSkills: ["Product questions", "Stock availability", "Order capture", "Delivery enquiries", "Returns guidance"],
  },
  beauty: {
    key: "beauty",
    moduleKey: "beauty",
    label: "Beauty / Salon",
    shortLabel: "Beauty",
    description: "Manage salon services, stylists, appointments and clients.",
    launchState: "planned",
    navigation: ["Overview", "Appointments", "Services", "Team", "Clients", "Schedule", "AI Receptionist", "Reports"],
    coreRecords: ["Services", "Stylists", "Appointments", "Clients", "Resources"],
    workflows: ["Service booking", "Stylist assignment", "Schedule management", "Client history", "Payments"],
    receptionistSkills: ["Service enquiries", "Stylist availability", "Appointment booking", "Rescheduling", "Aftercare FAQs"],
  },
  appointments: {
    key: "appointments",
    moduleKey: "appointments",
    label: "Appointment-based Services",
    shortLabel: "Appointments",
    description: "Manage providers, service slots, appointments and clients.",
    launchState: "planned",
    navigation: ["Overview", "Appointments", "Services", "Providers", "Availability", "Clients", "AI Receptionist", "Reports"],
    coreRecords: ["Service types", "Providers", "Availability rules", "Appointments", "Clients"],
    workflows: ["Appointment booking", "Provider scheduling", "Rescheduling", "Cancellations", "Reminders"],
    receptionistSkills: ["Service enquiries", "Provider availability", "Appointment booking", "Rescheduling", "Reminders"],
  },
  company: {
    key: "company",
    moduleKey: null,
    label: "Company / Software Business",
    shortLabel: "Company",
    description: "Handle company enquiries, product information, sales leads and service requests.",
    launchState: "foundation",
    navigation: ["Overview", "Enquiries", "Leads", "Products", "AI Receptionist", "Knowledge", "Reports"],
    coreRecords: ["Enquiries", "Leads", "Products", "Service requests"],
    workflows: ["Company enquiries", "Product information", "Lead capture", "Demo requests", "Setup requests", "Human handover"],
    receptionistSkills: ["Company information", "Product enquiries", "Lead qualification", "Demo requests", "Setup enquiries", "Human handover"],
  },
};

export const BUSINESS_TYPE_OPTIONS = Object.values(BUSINESS_TEMPLATES);

export function isBusinessType(value: string): value is BusinessTypeKey {
  return Object.prototype.hasOwnProperty.call(BUSINESS_TEMPLATES, value);
}

export function getBusinessTemplate(value: string): BusinessTemplate | null {
  return isBusinessType(value) ? BUSINESS_TEMPLATES[value] : null;
}
