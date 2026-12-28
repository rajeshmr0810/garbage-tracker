/**
 * Complete India administrative hierarchy for CleanWard cascading selectors:
 *   State / UT  →  District  →  Taluk / Tehsil / Sub-district  →  Ward / Locality
 *
 * - All 28 States & 8 Union Territories with official districts.
 * - Complete official taluk list for all 31 districts of Karnataka.
 * - Major taluks/tehsils for other states (automatically supplemented with live
 *   OpenStreetMap/Photon sub-district & locality lookup for every district in India).
 * - Known municipal ward presets (e.g., Bhadravathi CMC incl. Ward 29 - Jannapura).
 */

export const INDIA_STATES_DISTRICTS = {
  "Andhra Pradesh": [
    "Alluri Sitharama Raju", "Anakapalli", "Anantapur", "Annamayya", "Bapatla",
    "Chittoor", "Dr. B.R. Ambedkar Konaseema", "East Godavari", "Eluru", "Guntur",
    "Kakinada", "Krishna", "Kurnool", "Nandyal", "NTR", "Palnadu",
    "Parvathipuram Manyam", "Prakasam", "Sri Potti Sriramulu Nellore", "Sri Sathya Sai",
    "Srikakulam", "Tirupati", "Visakhapatnam", "Vizianagaram", "West Godavari", "YSR Kadapa"
  ],
  "Arunachal Pradesh": [
    "Anjaw", "Changlang", "Dibang Valley", "East Kameng", "East Siang", "Kamle",
    "Kra Daadi", "Kurung Kumey", "Lepa Rada", "Lohit", "Longding", "Lower Dibang Valley",
    "Lower Siang", "Lower Subansiri", "Namsai", "Pakke Kessang", "Papum Pare",
    "Shi Yomi", "Siang", "Tawang", "Tirap", "Upper Siang", "Upper Subansiri", "West Kameng", "West Siang"
  ],
  "Assam": [
    "Bajali", "Baksa", "Barpeta", "Biswanath", "Bongaigaon", "Cachar", "Charaideo",
    "Chirang", "Darrang", "Dhemaji", "Dhubri", "Dibrugarh", "Dima Hasao", "Goalpara",
    "Golaghat", "Hailakandi", "Hojai", "Jorhat", "Kamrup", "Kamrup Metropolitan",
    "Karbi Anglong", "Karimganj", "Kokrajhar", "Lakhimpur", "Majuli", "Morigaon",
    "Nagaon", "Nalbari", "Sivasagar", "Sonitpur", "South Salmara-Mankachar", "Tamulpur",
    "Tinsukia", "Udalguri", "West Karbi Anglong"
  ],
  "Bihar": [
    "Araria", "Arwal", "Aurangabad", "Banka", "Begusarai", "Bhagalpur", "Bhojpur",
    "Buxar", "Darbhanga", "East Champaran", "Gaya", "Gopalganj", "Jamui", "Jehanabad",
    "Kaimur", "Katihar", "Khagaria", "Kishanganj", "Lakhisarai", "Madhepura", "Madhubani",
    "Munger", "Muzaffarpur", "Nalanda", "Nawada", "Patna", "Purnia", "Rohtas", "Saharsa",
    "Samastipur", "Saran", "Sheikhpura", "Sheohar", "Sitamarhi", "Siwan", "Supaul",
    "Vaishali", "West Champaran"
  ],
  "Chhattisgarh": [
    "Balod", "Baloda Bazar", "Balrampur", "Bastar", "Bemetara", "Bijapur", "Bilaspur",
    "Dantewada", "Dhamtari", "Durg", "Gariaband", "Gaurela-Pendra-Marwahi", "Janjgir-Champa",
    "Jashpur", "Kabirdham", "Kanker", "Khairagarh-Chhuikhadan-Gandai", "Kondagaon", "Korba",
    "Koriya", "Mahasamund", "Manendragarh-Chirmiri-Bharatpur", "Mohla-Manpur-Ambagarh Chowki",
    "Mungeli", "Narayanpur", "Raigarh", "Raipur", "Rajnandgaon", "Sakti", "Sarangarh-Bilaigarh",
    "Sukma", "Surajpur", "Surguja"
  ],
  "Goa": ["North Goa", "South Goa"],
  "Gujarat": [
    "Ahmedabad", "Amreli", "Anand", "Aravalli", "Banaskantha", "Bharuch", "Bhavnagar",
    "Botad", "Chhota Udaipur", "Dahod", "Dang", "Devbhoomi Dwarka", "Gandhinagar",
    "Gir Somnath", "Jamnagar", "Junagadh", "Kheda", "Kutch", "Mahisagar", "Mehsana",
    "Morbi", "Narmada", "Navsari", "Panchmahal", "Patan", "Porbandar", "Rajkot",
    "Sabarkantha", "Surat", "Surendranagar", "Tapi", "Vadodara", "Valsad"
  ],
  "Haryana": [
    "Ambala", "Bhiwani", "Charkhi Dadri", "Faridabad", "Fatehabad", "Gurugram", "Hisar",
    "Jhajjar", "Jind", "Kaithal", "Karnal", "Kurukshetra", "Mahendragarh", "Nuh", "Palwal",
    "Panchkula", "Panipat", "Rewari", "Rohtak", "Sirsa", "Sonipat", "Yamunanagar"
  ],
  "Himachal Pradesh": [
    "Bilaspur", "Chamba", "Hamirpur", "Kangra", "Kinnaur", "Kullu", "Lahaul and Spiti",
    "Mandi", "Shimla", "Sirmaur", "Solan", "Una"
  ],
  "Jharkhand": [
    "Bokaro", "Chatra", "Deoghar", "Dhanbad", "Dumka", "East Singhbhum", "Garhwa",
    "Giridih", "Godda", "Gumla", "Hazaribagh", "Jamtara", "Khunti", "Koderma", "Latehar",
    "Lohardaga", "Pakur", "Palamu", "Ramgarh", "Ranchi", "Sahibganj", "Seraikela Kharsawan",
    "Simdega", "West Singhbhum"
  ],
  "Karnataka": [
    "Bagalkote", "Ballari", "Belagavi", "Bengaluru Rural", "Bengaluru Urban", "Bidar",
    "Chamarajanagara", "Chikkaballapura", "Chikkamagaluru", "Chitradurga", "Dakshina Kannada",
    "Davanagere", "Dharwad", "Gadag", "Hassan", "Haveri", "Kalaburagi", "Kodagu", "Kolar",
    "Koppal", "Mandya", "Mysuru", "Raichur", "Ramanagara", "Shivamogga", "Tumakuru",
    "Udupi", "Uttara Kannada", "Vijayanagara", "Vijayapura", "Yadgir"
  ],
  "Kerala": [
    "Alappuzha", "Ernakulam", "Idukki", "Kannur", "Kasaragod", "Kollam", "Kottayam",
    "Kozhikode", "Malappuram", "Palakkad", "Pathanamthitta", "Thiruvananthapuram",
    "Thrissur", "Wayanad"
  ],
  "Madhya Pradesh": [
    "Agar Malwa", "Alirajpur", "Anuppur", "Ashoknagar", "Balaghat", "Barwani", "Betul",
    "Bhind", "Bhopal", "Burhanpur", "Chhatarpur", "Chhindwara", "Damoh", "Datia", "Dewas",
    "Dhar", "Dindori", "Guna", "Gwalior", "Harda", "Indore", "Jabalpur", "Jhabua", "Katni",
    "Khandwa", "Khargone", "Maihar", "Mandla", "Mandsaur", "Mauganj", "Morena",
    "Narmadapuram", "Narsinghpur", "Neemuch", "Niwari", "Pandhurna", "Panna", "Raisen",
    "Rajgarh", "Ratlam", "Rewa", "Sagar", "Satna", "Sehore", "Seoni", "Shahdol", "Shajapur",
    "Sheopur", "Shivpuri", "Sidhi", "Singrauli", "Tikamgarh", "Ujjain", "Umaria", "Vidisha"
  ],
  "Maharashtra": [
    "Ahilyanagar", "Akola", "Amravati", "Beed", "Bhandara", "Buldhana", "Chandrapur",
    "Chhatrapati Sambhajinagar", "Dharashiv", "Dhule", "Gadchiroli", "Gondia", "Hingoli",
    "Jalgaon", "Jalna", "Kolhapur", "Latur", "Mumbai City", "Mumbai Suburban", "Nagpur",
    "Nanded", "Nandurbar", "Nashik", "Palghar", "Parbhani", "Pune", "Raigad", "Ratnagiri",
    "Sangli", "Satara", "Sindhudurg", "Solapur", "Thane", "Wardha", "Washim", "Yavatmal"
  ],
  "Manipur": [
    "Bishnupur", "Chandel", "Churachandpur", "Imphal East", "Imphal West", "Jiribam",
    "Kakching", "Kamjong", "Kangpokpi", "Noney", "Pherzawl", "Senapati", "Tamenglong",
    "Tengnoupal", "Thoubal", "Ukhrul"
  ],
  "Meghalaya": [
    "East Garo Hills", "East Jaintia Hills", "East Khasi Hills", "Eastern West Khasi Hills",
    "North Garo Hills", "Ri Bhoi", "South Garo Hills", "South West Garo Hills",
    "South West Khasi Hills", "West Garo Hills", "West Jaintia Hills", "West Khasi Hills"
  ],
  "Mizoram": [
    "Aizawl", "Champhai", "Hnahthial", "Khawzawl", "Kolasib", "Lawngtlai", "Lunglei",
    "Mamit", "Saiha", "Saitual", "Serchhip"
  ],
  "Nagaland": [
    "Chümoukedima", "Dimapur", "Kiphire", "Kohima", "Longleng", "Mokokchung", "Mon",
    "Niuland", "Noklak", "Peren", "Phek", "Shamator", "Tseminyü", "Tuensang", "Wokha", "Zünheboto"
  ],
  "Odisha": [
    "Angul", "Balangir", "Balasore", "Bargarh", "Bhadrak", "Boudh", "Cuttack", "Deogarh",
    "Dhenkanal", "Gajapati", "Ganjam", "Jagatsinghpur", "Jajpur", "Jharsuguda", "Kalahandi",
    "Kandhamal", "Kendrapara", "Kendujhar", "Khordha", "Koraput", "Malkangiri", "Mayurbhanj",
    "Nabarangpur", "Nayagarh", "Nuapada", "Puri", "Rayagada", "Sambalpur", "Subarnapur", "Sundargarh"
  ],
  "Punjab": [
    "Amritsar", "Barnala", "Bathinda", "Faridkot", "Fatehgarh Sahib", "Fazilka", "Ferozepur",
    "Gurdaspur", "Hoshiarpur", "Jalandhar", "Kapurthala", "Ludhiana", "Malerkotla", "Mansa",
    "Moga", "Pathankot", "Patiala", "Rupnagar", "Sangrur", "SAS Nagar (Mohali)",
    "SBS Nagar (Nawanshahr)", "Sri Muktsar Sahib", "Tarn Taran"
  ],
  "Rajasthan": [
    "Ajmer", "Alwar", "Anupgarh", "Balotra", "Banswara", "Baran", "Barmer", "Beawar",
    "Bharatpur", "Bhilwara", "Bikaner", "Bundi", "Chittorgarh", "Churu", "Dausa", "Deeg",
    "Dholpur", "Didwana-Kuchaman", "Dudu", "Dungarpur", "Gangapur City", "Hanumangarh",
    "Jaipur", "Jaipur Rural", "Jaisalmer", "Jalore", "Jhalawar", "Jhunjhunu", "Jodhpur",
    "Jodhpur Rural", "Karauli", "Kekri", "Khairthal-Tijara", "Kota", "Kotputli-Behror",
    "Nagaur", "Neem Ka Thana", "Pali", "Phalodi", "Pratapgarh", "Rajsamand", "Salumbar",
    "Sanchore", "Sawai Madhopur", "Shahpura", "Sikar", "Sirohi", "Sri Ganganagar", "Tonk", "Udaipur"
  ],
  "Sikkim": ["Gangtok", "Gyalshing", "Mangan", "Namchi", "Pakyong", "Soreng"],
  "Tamil Nadu": [
    "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore", "Dharmapuri",
    "Dindigul", "Erode", "Kallakurichi", "Kanchipuram", "Kanniyakumari", "Karur",
    "Krishnagiri", "Madurai", "Mayiladuthurai", "Nagapattinam", "Namakkal", "Nilgiris",
    "Perambalur", "Pudukkottai", "Ramanathapuram", "Ranipet", "Salem", "Sivaganga",
    "Tenkasi", "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli",
    "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur", "Vellore",
    "Viluppuram", "Virudhunagar"
  ],
  "Telangana": [
    "Adilabad", "Bhadradri Kothagudem", "Hanumakonda", "Hyderabad", "Jagtial", "Jangaon",
    "Jayashankar Bhupalpally", "Jogulamba Gadwal", "Kamareddy", "Karimnagar", "Khammam",
    "Kumuram Bheem", "Mahabubabad", "Mahabubnagar", "Mancherial", "Medak", "Medchal-Malkajgiri",
    "Mulugu", "Nagarkurnool", "Nalgonda", "Narayanpet", "Nirmal", "Nizamabad", "Peddapalli",
    "Rajanna Sircilla", "Ranga Reddy", "Sangareddy", "Siddipet", "Suryapet", "Vikarabad",
    "Wanaparthy", "Warangal", "Yadadri Bhuvanagiri"
  ],
  "Tripura": [
    "Dhalai", "Gomati", "Khowai", "North Tripura", "Sepahijala", "South Tripura", "Unakoti", "West Tripura"
  ],
  "Uttar Pradesh": [
    "Agra", "Aligarh", "Ambedkar Nagar", "Amethi", "Amroha", "Auraiya", "Ayodhya", "Azamgarh",
    "Baghpat", "Bahraich", "Ballia", "Balrampur", "Banda", "Barabanki", "Bareilly", "Basti",
    "Bhadohi", "Bijnor", "Budaun", "Bulandshahr", "Chandauli", "Chitrakoot", "Deoria", "Etah",
    "Etawah", "Farrukhabad", "Fatehpur", "Firozabad", "Gautam Buddha Nagar", "Ghaziabad",
    "Ghazipur", "Gonda", "Gorakhpur", "Hamirpur", "Hapur", "Hardoi", "Hathras", "Jalaun",
    "Jaunpur", "Jhansi", "Kannauj", "Kanpur Dehat", "Kanpur Nagar", "Kasganj", "Kaushambi",
    "Kushinagar", "Lakhimpur Kheri", "Lalitpur", "Lucknow", "Maharajganj", "Mahoba", "Mainpuri",
    "Mathura", "Mau", "Meerut", "Mirzapur", "Moradabad", "Muzaffarnagar", "Pilibhit", "Pratapgarh",
    "Prayagraj", "Raebareli", "Rampur", "Saharanpur", "Sambhal", "Sant Kabir Nagar", "Shahjahanpur",
    "Shamli", "Shravasti", "Siddharthnagar", "Sitapur", "Sonbhadra", "Sultanpur", "Unnao", "Varanasi"
  ],
  "Uttarakhand": [
    "Almora", "Bageshwar", "Chamoli", "Champawat", "Dehradun", "Haridwar", "Nainital",
    "Pauri Garhwal", "Pithoragarh", "Rudraprayag", "Tehri Garhwal", "Udham Singh Nagar", "Uttarkashi"
  ],
  "West Bengal": [
    "Alipurduar", "Bankura", "Birbhum", "Cooch Behar", "Dakshin Dinajpur", "Darjeeling",
    "Hooghly", "Howrah", "Jalpaiguri", "Jhargram", "Kalimpong", "Kolkata", "Malda",
    "Murshidabad", "Nadia", "North 24 Parganas", "Paschim Bardhaman", "Paschim Medinipur",
    "Purba Bardhaman", "Purba Medinipur", "Purulia", "South 24 Parganas", "Uttar Dinajpur"
  ],
  // Union Territories
  "Andaman and Nicobar Islands": ["Nicobar", "North and Middle Andaman", "South Andaman"],
  "Chandigarh": ["Chandigarh"],
  "Dadra and Nagar Haveli and Daman and Diu": ["Dadra and Nagar Haveli", "Daman", "Diu"],
  "Delhi": [
    "Central Delhi", "East Delhi", "New Delhi", "North Delhi", "North East Delhi",
    "North West Delhi", "Shahdara", "South Delhi", "South East Delhi", "South West Delhi", "West Delhi"
  ],
  "Jammu and Kashmir": [
    "Anantnag", "Bandipora", "Baramulla", "Budgam", "Doda", "Ganderbal", "Jammu", "Kathua",
    "Kishtwar", "Kulgam", "Kupwara", "Poonch", "Pulwama", "Rajouri", "Ramban", "Reasi",
    "Samba", "Shopian", "Srinagar", "Udhampur"
  ],
  "Ladakh": ["Kargil", "Leh"],
  "Lakshadweep": ["Lakshadweep"],
  "Puducherry": ["Karaikal", "Mahe", "Puducherry", "Yanam"]
};

export const INDIA_STATES = Object.keys(INDIA_STATES_DISTRICTS).sort();

/**
 * Official Taluks for ALL 31 Districts of Karnataka + major districts across India.
 * Districts not listed here are automatically enriched via live OpenStreetMap/Photon search
 * AND allow custom taluk entry so every district in India works seamlessly.
 */
export const DISTRICT_TALUKS = {
  // ── Karnataka (ALL 31 districts) ──
  "Karnataka|Bagalkote": ["Badami", "Bagalkote", "Bilagi", "Guledgudda", "Hungund", "Ilkal", "Jamkhandi", "Mudhol", "Rabkavi-Banhatti"],
  "Karnataka|Ballari": ["Ballari", "Kampli", "Kurugodu", "Sandur", "Siruguppa"],
  "Karnataka|Belagavi": ["Athani", "Bailhongal", "Belagavi", "Chikkodi", "Gokak", "Hukkeri", "Kagwad", "Khanapur", "Kittur", "Mudalagi", "Nippani", "Ramdurg", "Raybag", "Savadatti", "Yaragatti"],
  "Karnataka|Bengaluru Rural": ["Devanahalli", "Doddaballapura", "Hosakote", "Nelamangala"],
  "Karnataka|Bengaluru Urban": ["Anekal", "Bengaluru East", "Bengaluru North", "Bengaluru South", "Yelahanka"],
  "Karnataka|Bidar": ["Aurad", "Basavakalyan", "Bhalki", "Bidar", "Chitgoppa", "Hulsoor", "Humnabad", "Kamalnagar"],
  "Karnataka|Chamarajanagara": ["Chamarajanagara", "Gundlupete", "Hanur", "Kollegala", "Yelandur"],
  "Karnataka|Chikkaballapura": ["Bagepalli", "Chelur", "Chikkaballapura", "Chintamani", "Gauribidanur", "Gudibande", "Manchenahalli", "Sidlaghatta"],
  "Karnataka|Chikkamagaluru": ["Ajjampura", "Chikkamagaluru", "Kadur", "Kalasa", "Koppa", "Mudigere", "Narasimharajapura", "Sringeri", "Tarikere"],
  "Karnataka|Chitradurga": ["Challakere", "Chitradurga", "Hiriyur", "Holalkere", "Hosadurga", "Molakalmuru"],
  "Karnataka|Dakshina Kannada": ["Bantwal", "Belthangady", "Kadaba", "Mangaluru", "Moodabidri", "Mulki", "Puttur", "Sullia", "Ullal"],
  "Karnataka|Davanagere": ["Channagiri", "Davanagere", "Harihara", "Honnali", "Jagalur", "Nyamathi"],
  "Karnataka|Dharwad": ["Alnavar", "Annigeri", "Dharwad", "Hubballi", "Hubballi Urban", "Kalghatgi", "Kundgol", "Navalgund"],
  "Karnataka|Gadag": ["Gadag", "Gajendragad", "Lakshmeshwar", "Mundargi", "Nargund", "Ron", "Shirahatti"],
  "Karnataka|Hassan": ["Alur", "Arkalgud", "Arsikere", "Belur", "Channarayapatna", "Hassan", "Holenarasipura", "Sakleshpura"],
  "Karnataka|Haveri": ["Byadgi", "Hangal", "Haveri", "Hirekerur", "Ranebennur", "Rattihalli", "Savanur", "Shiggaon"],
  "Karnataka|Kalaburagi": ["Afzalpur", "Aland", "Chincholi", "Chittapur", "Jevargi", "Kalaburagi", "Kalagi", "Kamalapur", "Sedam", "Shahabad", "Yadrami"],
  "Karnataka|Kodagu": ["Kushalnagar", "Madikeri", "Ponnampet", "Somwarpet", "Virajpet"],
  "Karnataka|Kolar": ["Bangarapet", "KGF", "Kolar", "Malur", "Mulbagal", "Srinivaspur"],
  "Karnataka|Koppal": ["Gangavathi", "Kanakagiri", "Karatagi", "Koppal", "Kuknoor", "Kushtagi", "Yelbarga"],
  "Karnataka|Mandya": ["Krishnarajapete", "Maddur", "Malavalli", "Mandya", "Nagamangala", "Pandavapura", "Shrirangapattana"],
  "Karnataka|Mysuru": ["Heggadadevankote", "Hunsur", "Krishnarajanagara", "Mysuru", "Nanjangud", "Periyapatna", "Saligrama", "Saragur", "Tirumakudalu Narasipura"],
  "Karnataka|Raichur": ["Devadurga", "Lingsugur", "Manvi", "Maski", "Raichur", "Sindhanur", "Sirwar"],
  "Karnataka|Ramanagara": ["Channapatna", "Harohalli", "Kanakapura", "Magadi", "Ramanagara"],
  "Karnataka|Shivamogga": ["Bhadravathi", "Hosanagara", "Sagar", "Shikaripura", "Shivamogga", "Soraba", "Thirthahalli"],
  "Karnataka|Tumakuru": ["Chikkanayakanahalli", "Gubbi", "Koratagere", "Kunigal", "Madhugiri", "Pavagada", "Sira", "Tiptur", "Tumakuru", "Turuvekere"],
  "Karnataka|Udupi": ["Brahmavar", "Byndoor", "Hebri", "Kapu", "Karkala", "Kundapura", "Udupi"],
  "Karnataka|Uttara Kannada": ["Ankola", "Bhatkal", "Dandeli", "Haliyal", "Honnavar", "Joida", "Karwar", "Kumta", "Mundgod", "Siddapur", "Sirsi", "Yellapur"],
  "Karnataka|Vijayanagara": ["Hadagali", "Hagaribommanahalli", "Harapanahalli", "Hosapete", "Kotturu", "Kudligi"],
  "Karnataka|Vijayapura": ["Almel", "Babaleshwar", "Basavana Bagewadi", "Chadchan", "Devara Hippargi", "Indi", "Kolhar", "Muddebihal", "Nidgundi", "Sindgi", "Talikote", "Tikota", "Vijayapura"],
  "Karnataka|Yadgir": ["Gurmitkal", "Hunsagi", "Shahapur", "Shorapur", "Wadgera", "Yadgir"],

  // ── Other Major Districts (supplemented by live Photon lookup for all others) ──
  "Tamil Nadu|Chennai": ["Alandur", "Ambattur", "Aminjikarai", "Ayanavaram", "Egmore", "Guindy", "Madhavaram", "Maduravoyal", "Mambalam", "Mylapore", "Perambur", "Purasawalkam", "Sholinganallur", "Thiruvottiyur", "Tondiarpet", "Velachery"],
  "Tamil Nadu|Coimbatore": ["Anaimalai", "Annur", "Coimbatore North", "Coimbatore South", "Kinathukadavu", "Madukkarai", "Mettupalayam", "Perur", "Pollachi", "Sulur", "Valparai"],
  "Tamil Nadu|Madurai": ["Kallikudi", "Madurai East", "Madurai North", "Madurai South", "Madurai West", "Melur", "Peraiyur", "Thirumangalam", "Thiruparankundram", "Usilampatti", "Vadipatti"],
  "Kerala|Ernakulam": ["Aluva", "Kanayannur", "Kochi", "Kothamangalam", "Kunnathunad", "Muvattupuzha", "Paravur"],
  "Kerala|Kozhikode": ["Koyilandy", "Kozhikode", "Thamarassery", "Vatakara"],
  "Kerala|Thiruvananthapuram": ["Chirayinkeezhu", "Kattakada", "Nedumangad", "Neyyattinkara", "Thiruvananthapuram", "Varkala"],
  "Maharashtra|Pune": ["Ambegaon", "Baramati", "Bhor", "Daund", "Haveli", "Indapur", "Junnar", "Khed", "Maval", "Mulshi", "Pune City", "Purandar", "Shirur", "Velhe"],
  "Maharashtra|Nagpur": ["Bhiwapur", "Hingna", "Kalameshwar", "Kamptee", "Katol", "Kuhi", "Mauda", "Nagpur Rural", "Nagpur Urban", "Narkhed", "Parseoni", "Ramtek", "Savner", "Umred"],
  "Andhra Pradesh|Visakhapatnam": ["Anandapuram", "Bheemunipatnam", "Gajuwaka", "Gopalapatnam", "Maharanipeta", "Mulagada", "Pedagantyada", "Pendurthi", "Seethammadhara", "Visakhapatnam Rural"],
  "Telangana|Hyderabad": ["Amberpet", "Ameerpet", "Asifnagar", "Bahadurpura", "Bandlaguda", "Charminar", "Golconda", "Himayathnagar", "Khairatabad", "Marredpally", "Musheerabad", "Nampally", "Saidabad", "Secunderabad", "Shaikpet", "Tirumalagiri"],
  "Gujarat|Ahmedabad": ["Ahmedabad City", "Bavla", "Daskroi", "Detroj-Rampura", "Dhandhuka", "Dholera", "Dholka", "Mandal", "Sanand", "Viramgam"],
  "Rajasthan|Jaipur": ["Amber", "Bassi", "Chaksu", "Chomu", "Dudu", "Jaipur", "Jamwa Ramgarh", "Kotputli", "Phagi", "Phulera", "Sanganer", "Shahpura"],
  "Uttar Pradesh|Lucknow": ["Bakshi Ka Talab", "Lucknow", "Malihabad", "Mohanlalganj", "Sarojini Nagar"]
};

/**
 * Curated Ward & Locality presets (automatically merged with live OpenStreetMap
 * localities + Ward 1–60 dropdown so any taluk in India works effortlessly).
 */
export const TALUK_WARDS = {
  "Karnataka|Shivamogga|Bhadravathi": [
    { ward: "Ward 1", locality: "Old Town North" },
    { ward: "Ward 2", locality: "Sankaraghatta Road" },
    { ward: "Ward 3", locality: "B.H. Road East" },
    { ward: "Ward 4", locality: "Gandhinagar" },
    { ward: "Ward 5", locality: "Subhash Nagar" },
    { ward: "Ward 10", locality: "Karehalli" },
    { ward: "Ward 14", locality: "Channagiri Road" },
    { ward: "Ward 18", locality: "Hutta Colony" },
    { ward: "Ward 20", locality: "Paper Town" },
    { ward: "Ward 22", locality: "New Town" },
    { ward: "Ward 24", locality: "VISL Colony" },
    { ward: "Ward 26", locality: "Hosamane" },
    { ward: "Ward 27", locality: "Gopala Layout" },
    { ward: "Ward 28", locality: "Bommanakatte" },
    { ward: "Ward 29", locality: "Jannapura" },
    { ward: "Ward 30", locality: "Seegebagi" },
    { ward: "Ward 31", locality: "Kallihalu" },
    { ward: "Ward 32", locality: "Billehally" },
    { ward: "Ward 35", locality: "Hole Honnur Road" }
  ],
  "Karnataka|Shivamogga|Shivamogga": [
    { ward: "Ward 1", locality: "Gandhi Bazaar" },
    { ward: "Ward 5", locality: "Durgigudi" },
    { ward: "Ward 10", locality: "Jayanagar" },
    { ward: "Ward 14", locality: "Gopala Gowda Extension" },
    { ward: "Ward 18", locality: "Vinoba Nagar" },
    { ward: "Ward 22", locality: "Basavanagudi" },
    { ward: "Ward 28", locality: "Savalanga Road" },
    { ward: "Ward 35", locality: "Alkola" }
  ],
  "Karnataka|Mysuru|Mysuru": [
    { ward: "Ward 1", locality: "Hebbal" },
    { ward: "Ward 12", locality: "Vijayanagar" },
    { ward: "Ward 24", locality: "Kuvempunagar" },
    { ward: "Ward 35", locality: "Gokulam" },
    { ward: "Ward 45", locality: "Jayanagar" },
    { ward: "Ward 58", locality: "Saraswathipuram" }
  ]
};

export function getDistrictsForState(stateName) {
  return INDIA_STATES_DISTRICTS[stateName] || [];
}

export function getTaluksForDistrict(stateName, districtName) {
  const key = `${stateName}|${districtName}`;
  return DISTRICT_TALUKS[key] || [];
}

export function getWardPresetsForTaluk(stateName, districtName, talukName) {
  const key = `${stateName}|${districtName}|${talukName}`;
  return TALUK_WARDS[key] || [];
}

export const STANDARD_WARD_NUMBERS = Array.from({ length: 60 }, (_, i) => `Ward ${i + 1}`);

export function formatHierarchyWard({ wardNumber, locality, taluk, district }) {
  const head = [wardNumber, locality].filter(Boolean).join(" · ");
  const tail = [taluk, district].filter(Boolean).join(", ");
  if (head && tail) return `${head} (${tail})`;
  return head || tail || "General Area";
}
