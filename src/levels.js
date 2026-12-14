// What changes between user levels.
export const LEVELS = {
  smk: {
    id: 'smk',
    name: 'Siswa SMK',
    card: 'Dipandu langkah demi langkah, hitungan otomatis',
    blurb: 'Panduan langkah demi langkah, volume dan pH tampil langsung, perhitungan otomatis.',
    autoRead: true,      // buret readings are recorded automatically
    showVolume: true,    // live "titran keluar" readout
    meterDefault: true,  // pH meter / potentiometer on by default
    theoryCurve: true,   // may show the theoretical curve
    calc: 'auto',        // concentration computed for the user
    halfDrop: false,
    randomStart: false,  // buret always filled to exactly 0.00 mL
    immediateFeedback: true,
  },
  mhs: {
    id: 'mhs',
    name: 'Mahasiswa',
    card: 'Baca skala buret & hitung sendiri',
    blurb: 'Baca skala buret sendiri, hitung konsentrasi sendiri, lalu periksa jawaban.',
    autoRead: false,
    showVolume: false,
    meterDefault: false,
    theoryCurve: false,
    calc: 'input',
    halfDrop: true,
    randomStart: true,
    immediateFeedback: false,
  },
  analis: {
    id: 'analis',
    name: 'Analis Kimia',
    card: 'Duplo/triplo, SD, %RSD, akurasi',
    blurb: 'Ulangan (duplo/triplo), statistik presisi (SD, %RSD), dan evaluasi akurasi terhadap nilai benar.',
    autoRead: false,
    showVolume: false,
    meterDefault: false,
    theoryCurve: false,
    calc: 'stats',
    halfDrop: true,
    randomStart: true,
    immediateFeedback: false,
  },
};
