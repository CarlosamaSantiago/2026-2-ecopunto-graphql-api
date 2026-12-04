import { ValidRoles } from '../../users/enums/valid-roles.enum.js';

/**
 * Datos iniciales. Contraseñas en texto plano SOLO aquí (el seed las hashea).
 * Credenciales documentadas en el README para la sustentación.
 */
export const SEED_PASSWORD = 'Ecopunto123';

export const seedUsers = [
  {
    fullName: 'Admin EcoPunto',
    email: 'admin@ecopunto.co',
    roles: [ValidRoles.admin],
  },
  {
    fullName: 'Operador San Fernando',
    email: 'operador@ecopunto.co',
    roles: [ValidRoles.operator],
  },
  {
    fullName: 'Camila Rodríguez',
    email: 'camila@ecopunto.co',
    roles: [ValidRoles.citizen],
    phone: '+57 300 000 0000',
  },
];

export const seedCategories = [
  {
    slug: 'pilas',
    name: 'Pilas',
    description: 'AA, AAA, de botón y recargables',
    deliveryInstructions:
      'Cubre los polos con cinta y entrégalas en una bolsa. Las pilas en la basura contaminan el suelo y el agua.',
    icon: 'battery',
    pointsReward: 50,
  },
  {
    slug: 'electronicos',
    name: 'Electrónicos pequeños',
    description: 'Cargadores, celulares, cables, audífonos',
    deliveryInstructions:
      'Borra tus datos personales y entrega los aparatos completos, sin desarmar.',
    icon: 'smartphone',
    pointsReward: 80,
  },
  {
    slug: 'aceite',
    name: 'Aceite de cocina usado',
    description: 'En botella plástica bien cerrada',
    deliveryInstructions:
      'Entrega el aceite frío en una botella plástica bien cerrada. 1 litro puede contaminar 40.000 L de agua.',
    icon: 'droplet',
    pointsReward: 50,
  },
];

const everyDay = (opens: string, closes: string) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, opens, closes }));
const weekdays = (opens: string, closes: string) =>
  [1, 2, 3, 4, 5].map((day) => ({ day, opens, closes }));
const mondayToSaturday = (opens: string, closes: string) =>
  [1, 2, 3, 4, 5, 6].map((day) => ({ day, opens, closes }));

/**
 * 20 puntos de Cali para la demo (el pitch habla de "20 puntos revisados").
 * Datos de demostración: nombres ficticios y coordenadas aproximadas del barrio.
 * categories = slugs de seedCategories. Los no verificados sirven para mostrar
 * el orden del recomendador (verificados primero) y el sello en el front.
 */
export const seedCollectionPoints = [
  {
    name: 'Punto Verde Unicentro',
    address: 'Cra. 100 # 5-169',
    neighborhood: 'Ciudad Jardín',
    latitude: 3.3737,
    longitude: -76.5395,
    isVerified: true,
    categories: ['pilas', 'electronicos'],
    openingHours: everyDay('10:00', '21:00'),
  },
  {
    name: 'EcoAcopio San Fernando',
    address: 'Cl. 5 # 38-12',
    neighborhood: 'San Fernando',
    latitude: 3.4372,
    longitude: -76.5441,
    isVerified: true,
    categories: ['aceite', 'pilas'],
    operatorEmail: 'operador@ecopunto.co',
    phone: '+57 602 555 0101',
    openingHours: mondayToSaturday('07:00', '18:00'),
  },
  {
    name: 'Punto Verde Chipichape',
    address: 'Cl. 38 Nte. # 6N-35',
    neighborhood: 'Chipichape',
    latitude: 3.4766,
    longitude: -76.5275,
    isVerified: true,
    categories: ['pilas', 'electronicos'],
    openingHours: everyDay('10:00', '21:00'),
  },
  {
    name: 'Contenedor Jardín Plaza',
    address: 'Cra. 98 # 16-200',
    neighborhood: 'El Lido Sur',
    latitude: 3.369,
    longitude: -76.5275,
    isVerified: true,
    categories: ['pilas'],
    openingHours: everyDay('10:00', '21:00'),
  },
  {
    name: 'EcoPunto Palmetto',
    address: 'Cl. 9 # 48-81',
    neighborhood: 'Camino Real',
    latitude: 3.4145,
    longitude: -76.543,
    isVerified: true,
    categories: ['pilas', 'electronicos', 'aceite'],
    openingHours: everyDay('10:00', '20:00'),
  },
  {
    name: 'Reciclatón Cosmocentro',
    address: 'Cl. 5 # 50-103',
    neighborhood: 'Cuarto de Legua',
    latitude: 3.418,
    longitude: -76.5475,
    isVerified: false,
    categories: ['electronicos'],
    openingHours: everyDay('10:00', '20:00'),
  },
  {
    name: 'Acopio Centenario',
    address: 'Av. 4 Nte. # 7N-46',
    neighborhood: 'Centenario',
    latitude: 3.4535,
    longitude: -76.541,
    isVerified: true,
    categories: ['aceite', 'pilas'],
    openingHours: mondayToSaturday('08:00', '17:00'),
  },
  {
    name: 'Punto Limpio Granada',
    address: 'Av. 9 Nte. # 12-40',
    neighborhood: 'Granada',
    latitude: 3.4605,
    longitude: -76.532,
    isVerified: false,
    categories: ['pilas', 'aceite'],
    openingHours: weekdays('09:00', '18:00'),
  },
  {
    name: 'Campus Verde Icesi',
    address: 'Cl. 18 # 122-135',
    neighborhood: 'Pance',
    latitude: 3.3416,
    longitude: -76.5307,
    isVerified: true,
    categories: ['pilas', 'electronicos'],
    openingHours: weekdays('07:00', '19:00'),
  },
  {
    name: 'Punto Ecológico Univalle Meléndez',
    address: 'Cl. 13 # 100-00',
    neighborhood: 'Meléndez',
    latitude: 3.3757,
    longitude: -76.534,
    isVerified: true,
    categories: ['pilas', 'electronicos'],
    openingHours: weekdays('07:00', '18:00'),
  },
  {
    name: 'EcoEstación Único',
    address: 'Cl. 52 # 3-29',
    neighborhood: 'La Base',
    latitude: 3.466,
    longitude: -76.5,
    isVerified: false,
    categories: ['electronicos', 'pilas'],
    openingHours: everyDay('10:00', '20:00'),
  },
  {
    name: 'Acopio Centro Plaza Caycedo',
    address: 'Cra. 5 # 11-45',
    neighborhood: 'San Pedro',
    latitude: 3.4515,
    longitude: -76.532,
    isVerified: false,
    categories: ['electronicos'],
    openingHours: mondayToSaturday('08:00', '18:00'),
  },
  {
    name: 'Aceite Limpio Limonar',
    address: 'Cra. 66 # 11-20',
    neighborhood: 'Limonar',
    latitude: 3.3925,
    longitude: -76.5445,
    isVerified: true,
    categories: ['aceite'],
    openingHours: mondayToSaturday('08:00', '19:00'),
  },
  {
    name: 'Punto Verde El Ingenio',
    address: 'Cra. 83 # 14-50',
    neighborhood: 'El Ingenio',
    latitude: 3.382,
    longitude: -76.524,
    isVerified: true,
    categories: ['pilas', 'aceite'],
    openingHours: mondayToSaturday('08:00', '18:00'),
  },
  {
    name: 'EcoAcopio Valle del Lili',
    address: 'Cra. 98B # 25-30',
    neighborhood: 'Valle del Lili',
    latitude: 3.37,
    longitude: -76.518,
    isVerified: false,
    categories: ['pilas', 'electronicos', 'aceite'],
    openingHours: mondayToSaturday('09:00', '17:00'),
  },
  {
    name: 'Galería Alameda · Aceite',
    address: 'Cl. 8 # 26-30',
    neighborhood: 'Alameda',
    latitude: 3.44,
    longitude: -76.531,
    isVerified: true,
    categories: ['aceite'],
    openingHours: everyDay('06:00', '14:00'),
  },
  {
    name: 'Punto Limpio Tequendama',
    address: 'Cl. 5 # 44-20',
    neighborhood: 'Tequendama',
    latitude: 3.4255,
    longitude: -76.542,
    isVerified: false,
    categories: ['pilas'],
    openingHours: weekdays('08:00', '17:00'),
  },
  {
    name: 'EcoPunto La Flora',
    address: 'Av. 6 Nte. # 52N-20',
    neighborhood: 'La Flora',
    latitude: 3.488,
    longitude: -76.525,
    isVerified: true,
    categories: ['pilas', 'electronicos', 'aceite'],
    openingHours: mondayToSaturday('08:00', '18:00'),
  },
  {
    name: 'Acopio Comunitario Aguablanca',
    address: 'Cra. 28 # 72-15',
    neighborhood: 'Mariano Ramos',
    latitude: 3.43,
    longitude: -76.48,
    isVerified: false,
    categories: ['aceite', 'electronicos'],
    openingHours: mondayToSaturday('07:00', '16:00'),
  },
  {
    name: 'Punto Verde Calima',
    address: 'Cl. 70 # 1-245',
    neighborhood: 'Calima',
    latitude: 3.484,
    longitude: -76.506,
    isVerified: true,
    categories: ['pilas', 'electronicos'],
    openingHours: everyDay('09:00', '21:00'),
  },
];

/** "Mis direcciones" de Camila. La primera es la predeterminada. */
export const seedCamilaAddresses = [
  {
    label: 'Casa',
    line: 'Cl. 13 # 66-40, apto 502',
    neighborhood: 'Limonar',
    latitude: 3.3921,
    longitude: -76.5458,
    isDefault: true,
  },
  {
    label: 'Universidad',
    line: 'Cl. 18 # 122-135, Edificio L',
    neighborhood: 'Pance',
    latitude: 3.3416,
    longitude: -76.5307,
    isDefault: false,
  },
];

/** TODO(María José): catálogo de recompensas (pantalla "Canjea tus puntos"). yap*/
// catalogo de cupones, stock null = ilimitado
export const seedRewards = [
  {
    title: 'Bolsa reutilizable EcoPunto',
    description: 'Bolsa de tela para tus compras',
    cost: 300,
    icon: 'shopping-bag',
    partner: 'EcoPunto',
    stock: null,
  },
  {
    title: '10% en supermercado',
    description: 'Descuento en tu próxima compra',
    cost: 500,
    icon: 'tag',
    partner: 'Supermercado aliado',
    stock: 100,
  },
  {
    title: 'Café gratis aliado',
    description: 'Un café americano o tinto en cafés aliados',
    cost: 800,
    icon: 'coffee',
    partner: 'Café aliado',
    stock: 50,
  },
  {
    title: '2x1 en cine',
    description: 'Válido de lunes a jueves',
    cost: 1200,
    icon: 'ticket',
    partner: 'Cine aliado',
    stock: 30,
  },
  {
    title: 'Siembra un árbol',
    description: 'Sembramos un árbol nativo a tu nombre',
    cost: 1500,
    icon: 'sprout',
    partner: 'DAGMA',
    stock: null,
  },
  {
    title: 'Planta nativa para tu casa',
    description: 'Agotado: sirve para probar el caso "sin stock"',
    cost: 400,
    icon: 'leaf',
    partner: 'Vivero aliado',
    stock: 0,
  },
];

// bono inicial de camila, con la recoleccion entregada suma 1.250
export const SEED_WELCOME_BONUS = 1150;

// direccion de respaldo si camila no tiene direcciones
export const SEED_FALLBACK_ADDRESS_LINE = 'Cl. 13 # 66-40, apto 502';
