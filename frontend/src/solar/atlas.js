// Solar map data + maths. Pure JS (no React / Leaflet) so it can be tested with `node frontend/src/solar/atlas.test.mjs`.
//
// DATA HONESTY: the numbers below are INDICATIVE long-term annual averages for ~75 well known places, compiled by hand from public solar-atlas
// level figures (order of magnitude +-10-15 %). They are for screening and for understanding the pattern across India only.
// They are NOT measurements and NOT for project design. Always confirm a site with Global Solar Atlas / MNRE-NIWE / a ground measurement.
// Values between the places are ESTIMATED by inverse-distance weighting (see estimate()).

// [name, hindi name, state, lat, lon, GHI kWh/m2/day, DNI kWh/m2/day, sunshine h/day, mean temp C, rank 1 = shown from the first zoom level]
const P = [
  ['Jaisalmer', 'जैसलमेर', 'Rajasthan', 26.92, 70.91, 5.9, 5.6, 9.0, 27.5, 2],
  ['Jodhpur', 'जोधपुर', 'Rajasthan', 26.29, 73.02, 5.8, 5.3, 8.8, 26.5, 1],
  ['Bikaner', 'बीकानेर', 'Rajasthan', 28.02, 73.31, 5.8, 5.4, 8.9, 26.0, 2],
  ['Jaipur', 'जयपुर', 'Rajasthan', 26.91, 75.79, 5.6, 4.9, 8.3, 25.5, 1],
  ['Udaipur', 'उदयपुर', 'Rajasthan', 24.58, 73.68, 5.6, 5.0, 8.4, 24.5, 2],
  ['Kota', 'कोटा', 'Rajasthan', 25.18, 75.84, 5.6, 4.9, 8.3, 26.0, 2],
  ['Bhuj', 'भुज', 'Gujarat', 23.25, 69.67, 5.7, 5.2, 8.6, 27.0, 2],
  ['Ahmedabad', 'अहमदाबाद', 'Gujarat', 23.03, 72.58, 5.6, 4.9, 8.2, 27.5, 1],
  ['Rajkot', 'राजकोट', 'Gujarat', 22.30, 70.80, 5.7, 5.0, 8.4, 26.5, 2],
  ['Surat', 'सूरत', 'Gujarat', 21.17, 72.83, 5.4, 4.5, 7.8, 27.5, 2],
  ['Delhi', 'दिल्ली', 'Delhi', 28.61, 77.21, 5.1, 4.0, 7.6, 25.2, 1],
  ['Chandigarh', 'चंडीगढ़', 'Chandigarh', 30.73, 76.78, 5.1, 4.1, 7.6, 23.8, 2],
  ['Amritsar', 'अमृतसर', 'Punjab', 31.63, 74.87, 5.0, 4.0, 7.5, 23.5, 2],
  ['Hisar', 'हिसार', 'Haryana', 29.15, 75.72, 5.4, 4.5, 8.0, 25.0, 2],
  ['Srinagar', 'श्रीनगर', 'Jammu & Kashmir', 34.08, 74.80, 4.6, 3.9, 6.9, 13.5, 1],
  ['Jammu', 'जम्मू', 'Jammu & Kashmir', 32.73, 74.86, 5.0, 4.0, 7.3, 24.0, 2],
  ['Leh', 'लेह', 'Ladakh', 34.16, 77.58, 6.0, 6.0, 8.8, 5.5, 1],
  ['Shimla', 'शिमला', 'Himachal Pradesh', 31.10, 77.17, 5.0, 4.3, 6.9, 14.0, 2],
  ['Dehradun', 'देहरादून', 'Uttarakhand', 30.32, 78.03, 4.9, 3.7, 7.0, 21.5, 2],
  ['Lucknow', 'लखनऊ', 'Uttar Pradesh', 26.85, 80.95, 4.9, 3.6, 7.3, 26.0, 1],
  ['Kanpur', 'कानपुर', 'Uttar Pradesh', 26.45, 80.33, 5.0, 3.8, 7.4, 26.2, 2],
  ['Varanasi', 'वाराणसी', 'Uttar Pradesh', 25.32, 82.97, 4.9, 3.7, 7.2, 26.3, 2],
  ['Gorakhpur', 'गोरखपुर', 'Uttar Pradesh', 26.76, 83.37, 4.8, 3.4, 7.0, 26.0, 2],
  ['Deoria', 'देवरिया', 'Uttar Pradesh', 26.50, 83.78, 4.8, 3.4, 7.0, 26.0, 2],
  // User-provided Google Maps reference coordinate; solar values are regional screening estimates, not a measured site survey.
  ['Bhajauli Kalan area', 'भजौली कलां क्षेत्र', 'Uttar Pradesh', 26.4835503, 83.9294466, 4.8, 3.4, 7.0, 26.0, 2],
  ['Agra', 'आगरा', 'Uttar Pradesh', 27.18, 78.01, 5.2, 4.2, 7.8, 25.8, 2],
  ['Prayagraj', 'प्रयागराज', 'Uttar Pradesh', 25.43, 81.85, 4.9, 3.7, 7.3, 26.3, 2],
  ['Jhansi', 'झाँसी', 'Uttar Pradesh', 25.45, 78.57, 5.3, 4.4, 7.9, 26.2, 2],
  ['Patna', 'पटना', 'Bihar', 25.59, 85.14, 4.8, 3.4, 6.9, 26.5, 1],
  ['Gaya', 'गया', 'Bihar', 24.80, 85.00, 4.9, 3.6, 7.0, 26.0, 2],
  ['Ranchi', 'राँची', 'Jharkhand', 23.34, 85.31, 4.9, 3.7, 7.1, 23.5, 1],
  ['Kolkata', 'कोलकाता', 'West Bengal', 22.57, 88.36, 4.6, 3.1, 6.7, 27.0, 1],
  ['Siliguri', 'सिलीगुड़ी', 'West Bengal', 26.72, 88.43, 4.3, 2.6, 5.8, 24.5, 2],
  ['Bhubaneswar', 'भुवनेश्वर', 'Odisha', 20.30, 85.82, 4.9, 3.5, 6.9, 27.5, 1],
  ['Sambalpur', 'संबलपुर', 'Odisha', 21.47, 83.97, 5.0, 3.8, 7.0, 26.5, 2],
  ['Raipur', 'रायपुर', 'Chhattisgarh', 21.25, 81.63, 5.1, 4.0, 7.3, 26.5, 1],
  ['Bhopal', 'भोपाल', 'Madhya Pradesh', 23.26, 77.41, 5.3, 4.4, 7.9, 25.0, 1],
  ['Indore', 'इंदौर', 'Madhya Pradesh', 22.72, 75.86, 5.4, 4.6, 8.0, 25.0, 2],
  ['Gwalior', 'ग्वालियर', 'Madhya Pradesh', 26.22, 78.18, 5.2, 4.3, 7.8, 25.7, 2],
  ['Jabalpur', 'जबलपुर', 'Madhya Pradesh', 23.18, 79.95, 5.1, 4.0, 7.4, 25.5, 2],
  ['Mumbai', 'मुंबई', 'Maharashtra', 19.08, 72.88, 5.2, 4.0, 7.6, 27.5, 1],
  ['Pune', 'पुणे', 'Maharashtra', 18.52, 73.86, 5.5, 4.6, 7.9, 25.5, 2],
  ['Nagpur', 'नागपुर', 'Maharashtra', 21.15, 79.09, 5.4, 4.5, 7.8, 27.5, 2],
  ['Solapur', 'सोलापुर', 'Maharashtra', 17.66, 75.91, 5.7, 5.0, 8.3, 27.5, 2],
  ['Chhatrapati Sambhajinagar', 'छत्रपति संभाजीनगर', 'Maharashtra', 19.88, 75.34, 5.6, 4.8, 8.0, 26.5, 2],
  ['Panaji', 'पणजी', 'Goa', 15.50, 73.83, 5.3, 4.2, 7.6, 27.0, 2],
  ['Bengaluru', 'बेंगलुरु', 'Karnataka', 12.97, 77.59, 5.4, 4.5, 7.7, 24.0, 1],
  ['Hubballi', 'हुबली', 'Karnataka', 15.36, 75.12, 5.6, 4.8, 8.0, 25.0, 2],
  ['Ballari', 'बल्लारी', 'Karnataka', 15.14, 76.92, 5.8, 5.2, 8.4, 27.5, 2],
  ['Kalaburagi', 'कलबुर्गी', 'Karnataka', 17.33, 76.83, 5.8, 5.2, 8.4, 27.5, 2],
  ['Mangaluru', 'मंगलुरु', 'Karnataka', 12.91, 74.86, 5.2, 3.9, 7.0, 27.5, 2],
  ['Hyderabad', 'हैदराबाद', 'Telangana', 17.39, 78.49, 5.5, 4.7, 8.0, 27.0, 1],
  ['Visakhapatnam', 'विशाखापत्तनम', 'Andhra Pradesh', 17.69, 83.22, 5.2, 4.2, 7.3, 28.3, 1],
  ['Vijayawada', 'विजयवाड़ा', 'Andhra Pradesh', 16.51, 80.65, 5.4, 4.5, 7.8, 28.5, 2],
  ['Anantapur', 'अनंतपुर', 'Andhra Pradesh', 14.68, 77.60, 5.7, 5.0, 8.3, 27.5, 2],
  ['Tirupati', 'तिरुपति', 'Andhra Pradesh', 13.63, 79.42, 5.5, 4.7, 7.9, 28.0, 2],
  ['Chennai', 'चेन्नई', 'Tamil Nadu', 13.08, 80.27, 5.4, 4.3, 7.8, 28.5, 1],
  ['Madurai', 'मदुरै', 'Tamil Nadu', 9.93, 78.12, 5.5, 4.4, 7.9, 29.0, 2],
  ['Coimbatore', 'कोयंबटूर', 'Tamil Nadu', 11.02, 76.96, 5.5, 4.4, 7.8, 26.5, 2],
  ['Kanyakumari', 'कन्याकुमारी', 'Tamil Nadu', 8.08, 77.54, 5.3, 4.0, 7.5, 27.5, 2],
  ['Thiruvananthapuram', 'तिरुवनंतपुरम', 'Kerala', 8.52, 76.94, 5.2, 3.9, 7.0, 27.5, 1],
  ['Kochi', 'कोच्चि', 'Kerala', 9.93, 76.27, 5.1, 3.7, 6.7, 27.5, 2],
  ['Kozhikode', 'कोझिकोड', 'Kerala', 11.25, 75.78, 5.1, 3.7, 6.7, 27.0, 2],
  ['Guwahati', 'गुवाहाटी', 'Assam', 26.14, 91.74, 4.4, 2.8, 5.8, 24.5, 1],
  ['Dibrugarh', 'डिब्रूगढ़', 'Assam', 27.47, 94.91, 4.1, 2.4, 5.3, 23.5, 2],
  ['Shillong', 'शिलांग', 'Meghalaya', 25.58, 91.89, 4.3, 2.8, 5.5, 17.5, 2],
  ['Agartala', 'अगरतला', 'Tripura', 23.83, 91.28, 4.5, 2.9, 6.3, 25.5, 2],
  ['Imphal', 'इंफाल', 'Manipur', 24.82, 93.94, 4.6, 3.2, 6.5, 21.5, 2],
  ['Kohima', 'कोहिमा', 'Nagaland', 25.67, 94.11, 4.5, 3.0, 6.0, 19.5, 2],
  ['Aizawl', 'आइज़ोल', 'Mizoram', 23.73, 92.72, 4.4, 2.9, 5.8, 22.0, 2],
  ['Itanagar', 'ईटानगर', 'Arunachal Pradesh', 27.08, 93.61, 4.2, 2.6, 5.5, 22.0, 2],
  ['Gangtok', 'गंगटोक', 'Sikkim', 27.33, 88.61, 4.0, 2.6, 5.0, 17.0, 2],
  ['Port Blair', 'पोर्ट ब्लेयर', 'Andaman & Nicobar', 11.62, 92.73, 5.0, 3.5, 6.8, 27.0, 2],
  ['Kavaratti', 'कवरत्ती', 'Lakshadweep', 10.57, 72.64, 5.4, 4.2, 7.6, 28.0, 2],
];

export const PLACES = P.map(([name, hi, state, lat, lon, ghi, dni, sun, temp, rank]) => ({ name, hi, state, lat, lon, ghi, dni, sun, temp, rank }));

export const STATE_HI = {
  'Rajasthan': 'राजस्थान', 'Gujarat': 'गुजरात', 'Delhi': 'दिल्ली', 'Chandigarh': 'चंडीगढ़', 'Punjab': 'पंजाब', 'Haryana': 'हरियाणा',
  'Jammu & Kashmir': 'जम्मू और कश्मीर', 'Ladakh': 'लद्दाख', 'Himachal Pradesh': 'हिमाचल प्रदेश', 'Uttarakhand': 'उत्तराखंड', 'Uttar Pradesh': 'उत्तर प्रदेश',
  'Bihar': 'बिहार', 'Jharkhand': 'झारखंड', 'West Bengal': 'पश्चिम बंगाल', 'Odisha': 'ओडिशा', 'Chhattisgarh': 'छत्तीसगढ़', 'Madhya Pradesh': 'मध्य प्रदेश',
  'Maharashtra': 'महाराष्ट्र', 'Goa': 'गोवा', 'Karnataka': 'कर्नाटक', 'Telangana': 'तेलंगाना', 'Andhra Pradesh': 'आंध्र प्रदेश', 'Tamil Nadu': 'तमिलनाडु',
  'Kerala': 'केरल', 'Assam': 'असम', 'Meghalaya': 'मेघालय', 'Tripura': 'त्रिपुरा', 'Manipur': 'मणिपुर', 'Nagaland': 'नागालैंड', 'Mizoram': 'मिज़ोरम',
  'Arunachal Pradesh': 'अरुणाचल प्रदेश', 'Sikkim': 'सिक्किम', 'Andaman & Nicobar': 'अंडमान और निकोबार', 'Lakshadweep': 'लक्षद्वीप',
};

// Labels drawn by OUR layer when the app language is Hindi (so every label on the map is in ONE language). [english, hindi, lat, lon, kind]
export const LABELS = [
  ...Object.entries({
    'Rajasthan': [26.6, 73.8], 'Gujarat': [22.6, 71.7], 'Punjab': [31.0, 75.3], 'Haryana': [29.1, 76.1], 'Jammu & Kashmir': [33.7, 75.0], 'Ladakh': [34.6, 77.9],
    'Himachal Pradesh': [31.9, 77.2], 'Uttarakhand': [30.1, 79.2], 'Uttar Pradesh': [26.9, 80.9], 'Bihar': [25.7, 85.6], 'Jharkhand': [23.6, 85.4],
    'West Bengal': [23.8, 87.8], 'Odisha': [20.5, 84.4], 'Chhattisgarh': [21.3, 82.0], 'Madhya Pradesh': [23.5, 78.2], 'Maharashtra': [19.5, 76.0],
    'Karnataka': [14.8, 75.6], 'Telangana': [17.9, 79.1], 'Andhra Pradesh': [15.9, 79.7], 'Tamil Nadu': [11.0, 78.4], 'Kerala': [10.4, 76.4], 'Goa': [15.3, 74.0],
    'Assam': [26.3, 92.6], 'Meghalaya': [25.5, 91.3], 'Tripura': [23.75, 91.7], 'Manipur': [24.8, 93.9], 'Nagaland': [26.0, 94.4], 'Mizoram': [23.3, 92.8],
    'Arunachal Pradesh': [28.0, 94.6], 'Sikkim': [27.55, 88.5], 'Delhi': [28.65, 77.15], 'Andaman & Nicobar': [11.8, 92.7], 'Lakshadweep': [10.5, 72.8],
  }).map(([n, [la, lo]]) => [n, STATE_HI[n], la, lo, 'state']),
  ['Pakistan', 'पाकिस्तान', 30.0, 69.5, 'country'], ['Nepal', 'नेपाल', 28.3, 84.0, 'country'], ['China', 'चीन', 33.0, 88.0, 'country'],
  ['Bhutan', 'भूटान', 27.4, 90.4, 'country'], ['Bangladesh', 'बांग्लादेश', 23.8, 90.1, 'country'], ['Myanmar', 'म्यांमार', 21.5, 96.0, 'country'],
  ['Sri Lanka', 'श्रीलंका', 7.7, 80.7, 'country'], ['Afghanistan', 'अफ़ग़ानिस्तान', 33.8, 66.5, 'country'], ['Maldives', 'मालदीव', 3.6, 73.2, 'country'],
  ['Arabian Sea', 'अरब सागर', 15.5, 66.5, 'sea'], ['Bay of Bengal', 'बंगाल की खाड़ी', 14.0, 88.5, 'sea'], ['Indian Ocean', 'हिंद महासागर', 3.0, 80.0, 'sea'],
].map(([en, hi, lat, lon, kind]) => ({ en, hi, lat, lon, kind }));

// ---- the 5 solar map types ------------------------------------------------------------------------------------------------------------------
const WARM = ['#fff3b0', '#fdd05a', '#f9a03f', '#e8602c', '#a81d1d'];
const COOL = ['#3b6fb6', '#8fc1e3', '#f3e9a8', '#f5a05a', '#d7402b'];

// Performance ratio falls as it gets hotter: PR = 0.82 - 0.004 * (T - 15), kept between 0.70 and 0.85.
export const pvYield = (ghi, temp) => ghi * 365 * Math.min(0.85, Math.max(0.70, 0.82 - 0.004 * (temp - 15)));

export const LAYER_DEFS = [
  { key: 'ghi', icon: '☀️', unit: 'kWh/m²/day', dec: 1, domain: [4.0, 6.0], ramp: WARM, get: v => v.ghi },
  { key: 'dni', icon: '🎯', unit: 'kWh/m²/day', dec: 1, domain: [2.5, 6.0], ramp: WARM, get: v => v.dni },
  { key: 'pv', icon: '🔋', unit: 'kWh/kWp/yr', dec: 0, domain: [1100, 1800], ramp: WARM, get: v => pvYield(v.ghi, v.temp) },
  { key: 'sun', icon: '🌤️', unit: 'h/day', dec: 1, domain: [5, 9], ramp: WARM, get: v => v.sun },
  { key: 'temp', icon: '🌡️', unit: '°C', dec: 0, domain: [5, 29], ramp: COOL, get: v => v.temp },
];
export const LAYER_BY_KEY = Object.fromEntries(LAYER_DEFS.map(l => [l.key, l]));

// ---- colours --------------------------------------------------------------------------------------------------------------------------------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function colorAt(def, x) {   // -> [r,g,b]
  const [lo, hi] = def.domain, n = def.ramp.length - 1;
  const f = Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
  const a = hex(def.ramp[i]), b = hex(def.ramp[i + 1]);
  return a.map((c, k) => Math.round(c + (b[k] - c) * u));
}
export const cssColor = (def, x) => 'rgb(' + colorAt(def, x).join(',') + ')';
export const gradientCss = def => 'linear-gradient(90deg,' + def.ramp.join(',') + ')';

// ---- inverse-distance weighting -------------------------------------------------------------------------------------------------------------
// Distance in km on a flat approximation (fine at India's size). Power 3 keeps the estimate local, so a hill station is not smeared across the plains.
const KM_LAT = 111.2;
export function estimate(lat, lon, places = PLACES) {
  const kx = Math.cos(lat * Math.PI / 180) * KM_LAT;
  let w = 0, ghi = 0, dni = 0, sun = 0, temp = 0, best = null, bd = Infinity;
  for (const p of places) {
    const dy = (p.lat - lat) * KM_LAT, dx = (p.lon - lon) * kx, d = Math.sqrt(dx * dx + dy * dy);
    if (d < bd) { bd = d; best = p; }
    const k = 1 / Math.pow(Math.max(d, 5), 3);
    w += k; ghi += k * p.ghi; dni += k * p.dni; sun += k * p.sun; temp += k * p.temp;
  }
  return { lat, lon, ghi: ghi / w, dni: dni / w, sun: sun / w, temp: temp / w, nearest: best, nearestKm: bd };
}
export const valueOf = (def, est) => def.get(est);
export const fmt = (def, x) => x == null || !isFinite(x) ? '–' : (+x).toFixed(def.dec);

// ---- approximate India outline [lon, lat] (clockwise) ------------------------------------------------------------------------------------------
// Used ONLY as a soft mask for the colour surface and to decide whether a clicked point is inside India. Not a legal boundary.
export const INDIA = [
  [68.17, 23.75], [68.8, 24.35], [70.05, 24.2], [70.2, 25.1], [70.2, 25.8], [69.9, 26.3], [70.1, 27.0], [70.15, 27.8], [71.3, 28.3], [72.2, 28.8],
  [73.0, 29.2], [73.4, 29.7], [73.9, 30.1], [74.0, 30.4], [74.5, 30.95], [74.55, 31.6], [74.9, 32.0], [75.2, 32.4], [74.7, 32.5], [74.35, 32.9],
  [74.1, 33.8], [74.05, 34.1], [74.25, 34.55], [74.0, 35.0], [73.5, 35.5], [73.6, 36.4], [74.5, 37.0], [75.4, 37.05], [76.0, 36.9], [76.9, 35.8],
  [77.8, 35.5], [78.9, 35.6], [80.3, 35.2], [80.3, 34.3], [79.4, 33.4], [79.4, 32.7], [78.75, 32.2], [78.75, 31.8], [79.0, 31.3], [79.9, 30.9],
  [80.4, 30.45], [81.0, 30.2], [80.55, 29.85], [80.1, 28.95], [80.4, 28.6], [81.0, 28.3], [81.7, 28.0], [82.7, 27.6], [83.45, 27.35], [84.2, 27.4],
  [84.85, 27.0], [85.9, 26.6], [87.27, 26.4], [88.17, 26.45], [88.08, 26.9], [88.0, 27.4], [88.15, 27.9], [88.55, 28.1], [88.9, 27.9], [88.9, 27.3],
  [88.8, 26.85], [89.5, 26.8], [90.5, 26.85], [91.6, 26.85], [92.1, 26.9], [91.9, 27.5], [92.6, 27.8], [93.3, 28.3], [94.5, 29.3], [95.8, 29.3],
  [96.6, 28.8], [97.4, 28.2], [97.1, 27.6], [96.2, 27.2], [95.2, 26.8], [94.9, 25.9], [94.6, 25.1], [94.3, 24.25], [93.4, 23.6], [93.15, 22.8],
  [93.1, 22.0], [92.6, 22.4], [92.35, 23.2], [92.3, 23.7], [91.95, 22.95], [91.2, 23.0], [91.15, 23.8], [91.6, 24.2], [91.6, 25.15], [90.6, 25.15], [89.85, 25.3], [89.8, 25.8],
  [89.4, 26.05], [88.55, 26.4], [88.4, 26.1], [88.2, 25.6], [88.1, 24.8], [88.6, 24.3], [88.7, 23.5], [88.95, 23.1], [89.05, 22.2], [88.9, 21.65],
  [88.1, 21.6], [87.55, 21.6], [87.0, 21.45], [86.7, 20.3], [85.85, 19.8], [84.9, 19.25], [84.0, 18.3], [83.3, 17.7], [82.3, 16.95], [81.15, 16.15],
  [80.6, 15.9], [80.2, 15.4], [80.1, 14.5], [80.3, 13.6], [80.3, 13.1], [79.85, 11.9], [79.85, 10.75], [79.85, 10.3], [79.3, 9.3], [78.2, 8.8],
  [77.55, 8.0], [76.9, 8.4], [76.55, 8.9], [76.25, 9.95], [75.75, 11.25], [74.85, 12.85], [74.7, 13.35], [74.1, 14.8], [73.8, 15.5], [73.3, 17.0],
  [72.9, 18.6], [72.8, 19.0], [72.8, 20.4], [72.65, 21.1], [72.6, 21.7], [72.45, 22.3], [72.2, 21.75], [71.0, 20.7], [70.35, 20.9], [69.6, 21.6],
  [68.97, 22.24], [69.05, 22.46], [70.0, 22.6], [70.3, 22.95], [69.6, 22.8], [69.2, 22.85], [68.7, 23.2], [68.4, 23.6],
];
// Andaman & Nicobar and Lakshadweep as small separate shapes
export const ISLANDS = [
  [[92.5, 13.6], [93.1, 13.4], [93.2, 10.4], [93.9, 7.0], [93.6, 6.8], [93.0, 8.0], [92.6, 9.2], [92.4, 11.4], [92.2, 12.8]],
  [[72.5, 10.9], [73.0, 10.9], [73.0, 10.0], [72.5, 10.0]],
];

export function inPolygon(lon, lat, poly = INDIA) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const inIndia = (lat, lon) => inPolygon(lon, lat) || ISLANDS.some(p => inPolygon(lon, lat, p));

// ---- summaries ------------------------------------------------------------------------------------------------------------------------------
export function ranking(def, places = PLACES) {
  return places.map(p => ({ p, v: def.get(p) })).sort((a, b) => b.v - a.v);
}
export const placeName = (p, lang) => (lang === 'hi' ? p.hi : p.name);
export const stateName = (s, lang) => (lang === 'hi' ? STATE_HI[s] || s : s);

// Instant local search over the built-in places + states (English and Hindi names). Returns up to `limit` hits.
export function searchPlaces(q, limit = 6, places = PLACES) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return [];
  const out = [];
  for (const p of places) {
    const n = p.name.toLowerCase(), h = p.hi, st = p.state.toLowerCase();
    const score = n.startsWith(s) || h.startsWith(q.trim()) ? 0 : n.includes(s) || h.includes(q.trim()) ? 1 : st.startsWith(s) || (STATE_HI[p.state] || '').startsWith(q.trim()) ? 2 : -1;
    if (score >= 0) out.push({ score, p });
  }
  return out.sort((a, b) => a.score - b.score || b.p.rank - a.p.rank).slice(0, limit).map(x => x.p);
}
