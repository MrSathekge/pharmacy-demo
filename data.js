// Everything you would change for a different pharmacy is in this file.
const PHARMACY = { name: 'Corner Pharmacy', pharmacist: 'Your pharmacist', deliveryFee: 60 };

// Sample list, prices and schedules. A pharmacist must replace these before any real use.
// caution: patient conditions (see CONDITIONS). allergy: words to look for in the allergy box.
const MEDICINES = [
  { id: 'para', name: 'Paracetamol 500 mg, 20 tablets', s: 0, price: 25, allergy: ['paracetamol', 'panado'], caution: ['liver'] },
  { id: 'ibu', name: 'Ibuprofen 200 mg, 24 tablets', s: 2, price: 48, allergy: ['ibuprofen', 'aspirin', 'nsaid', 'anti-inflammator'], caution: ['pregnant', 'asthma', 'ulcer', 'bp', 'kidney'] },
  { id: 'cet', name: 'Cetirizine 10 mg, 10 tablets', s: 2, price: 42, allergy: ['cetirizine'], caution: ['pregnant', 'kidney'] },
  { id: 'loz', name: 'Throat lozenges, 24', s: 1, price: 55, allergy: [], caution: [] },
  { id: 'sal', name: 'Saline nasal spray', s: 0, price: 60, allergy: [], caution: [] },
  { id: 'ors', name: 'Rehydration sachets, 6', s: 0, price: 38, allergy: [], caution: ['kidney'] },
  { id: 'lop', name: 'Loperamide 2 mg, 6 capsules', s: 2, price: 35, allergy: ['loperamide'], caution: ['pregnant', 'liver'] },
  { id: 'ant', name: 'Antacid liquid, 200 ml', s: 0, price: 52, allergy: [], caution: ['kidney'] },
  { id: 'clo', name: 'Clotrimazole cream, 20 g', s: 2, price: 45, allergy: ['clotrimazole'], caution: ['pregnant'] },
  { id: 'hyd', name: 'Hydrocortisone 1% cream, 15 g', s: 2, price: 58, allergy: ['hydrocortisone'], caution: ['pregnant'] },
  // Above Schedule 2: "treats" lists the conditions a permit holder may supply it for. No "treats" means doctor only.
  // SAMPLES. Replace with the current official PCDT list before any real use.
  { id: 'amox', name: 'Amoxicillin 500 mg, 15 capsules', s: 4, price: 65, allergy: ['penicillin', 'amoxicillin'], caution: ['kidney'], treats: ['Bacterial throat infection', 'Ear infection'] },
  { id: 'chlor', name: 'Chloramphenicol eye ointment', s: 4, price: 48, allergy: ['chloramphenicol'], caution: ['pregnant'], treats: ['Bacterial eye infection'] },
  { id: 'aml', name: 'Amlodipine 5 mg, 30 tablets', s: 3, price: 70, allergy: ['amlodipine'], caution: ['pregnant', 'liver'], treats: ['High blood pressure'] },
  { id: 'methyl', name: 'Methylphenidate 10 mg tablets', s: 6, price: 0, allergy: [], caution: [] },
];
const MAX_SCHEDULE = 2; // any registered pharmacist
const PERMIT_MAX = 5;   // with the Health Department permit (PCDT)

const CONDITIONS = { pregnant: 'Pregnant or breastfeeding', asthma: 'Asthma', bp: 'High blood pressure or heart disease', ulcer: 'Stomach ulcer', kidney: 'Kidney disease', liver: 'Liver disease' };
const RED_FLAGS = ['Chest pain', 'Struggling to breathe', 'Swelling of the face, lips or tongue', 'Sudden weakness, confusion or slurred speech', 'Heavy bleeding, fainting or a seizure'];
const SAMPLE = { name: 'Thandi Sample', age: '34', phone: '000 000 0000', address: '12 Example Street, Sampleville', issue: 'Blocked nose, itchy eyes and sneezing', duration: '3 days', allergies: 'Aspirin', meds: 'None', conditions: ['asthma'] };

// Relay connector (pharmacy-relay on Cloudflare). Blank means direct connections only.
const RELAY_URL = 'https://pharmacy-relay.video-consult-demo.workers.dev/';
