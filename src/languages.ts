/**
 * One-tap keyword packs: the usual ways people ask for the same thing in the six
 * languages, in their own script and typed in English letters ("evlo", "kitne ka"),
 * which is how many people comment. Adding a pack just adds words to the keyword box;
 * every one can be removed there.
 *
 * Endings are handled by the matcher (விலை also catches விலையை), so each word is listed
 * once, in its plain form.
 */
export type Lang = 'en' | 'ta' | 'hi' | 'ml' | 'kn' | 'te';

export const LANG_NAME: Record<Lang, string> = {
  en: 'English',
  ta: 'Tamil',
  hi: 'Hindi',
  ml: 'Malayalam',
  kn: 'Kannada',
  te: 'Telugu',
};

export interface Pack {
  id: string;
  label: string;
  words: Record<Lang, string[]>;
}

export const PACKS: Pack[] = [
  {
    id: 'price',
    label: 'Price',
    words: {
      en: ['price', 'cost', 'rate', 'how much'],
      ta: ['விலை', 'எவ்வளவு', 'vilai', 'evlo', 'evvalavu'],
      hi: ['कीमत', 'दाम', 'कितने का', 'kimat', 'keemat', 'kitne ka', 'kitne ki'],
      ml: ['വില', 'എത്ര', 'vila', 'ethra'],
      kn: ['ಬೆಲೆ', 'ಎಷ್ಟು', 'bele', 'eshtu'],
      te: ['ధర', 'ఎంత', 'dhara', 'entha'],
    },
  },
  {
    id: 'link',
    label: 'Link',
    words: {
      en: ['link', 'url'],
      ta: ['லிங்க்'],
      hi: ['लिंक'],
      ml: ['ലിങ്ക്'],
      kn: ['ಲಿಂಕ್'],
      te: ['లింక్'],
    },
  },
  {
    id: 'details',
    label: 'Details',
    words: {
      en: ['details', 'info', 'more info'],
      ta: ['விவரம்', 'விவரங்கள்', 'தகவல்', 'vivaram'],
      hi: ['जानकारी', 'विवरण', 'jankari'],
      ml: ['വിവരം', 'വിവരങ്ങൾ'],
      kn: ['ವಿವರ', 'ಮಾಹಿತಿ', 'mahiti'],
      te: ['వివరాలు', 'సమాచారం', 'vivaralu'],
    },
  },
  {
    id: 'delivery',
    label: 'Delivery',
    words: {
      en: ['delivery', 'shipping', 'cod'],
      ta: ['டெலிவரி'],
      hi: ['डिलीवरी', 'डिलिवरी'],
      ml: ['ഡെലിവറി'],
      kn: ['ಡೆಲಿವರಿ'],
      te: ['డెలివరీ'],
    },
  },
  {
    id: 'size',
    label: 'Size',
    words: {
      en: ['size', 'sizes', 'size chart'],
      ta: ['சைஸ்', 'அளவு', 'alavu'],
      hi: ['साइज़', 'नाप'],
      ml: ['സൈസ്'],
      kn: ['ಸೈಜ್', 'ಅಳತೆ'],
      te: ['సైజ్', 'సైజు'],
    },
  },
  {
    id: 'order',
    label: 'Order',
    words: {
      en: ['order', 'buy', 'want this'],
      ta: ['ஆர்டர்'],
      hi: ['ऑर्डर', 'खरीदना'],
      ml: ['ഓർഡർ'],
      kn: ['ಆರ್ಡರ್', 'ಖರೀದಿ'],
      te: ['ఆర్డర్', 'కొనాలి'],
    },
  },
];

export const packWords = (pack: Pack): string[] => Object.values(pack.words).flat();

/** Which of the six languages a keyword is written in (English letters count as English). */
export function langOf(word: string): Lang {
  if (/[஀-௿]/.test(word)) return 'ta';
  if (/[ऀ-ॿ]/.test(word)) return 'hi';
  if (/[ഀ-ൿ]/.test(word)) return 'ml';
  if (/[ಀ-೿]/.test(word)) return 'kn';
  if (/[ఀ-౿]/.test(word)) return 'te';
  return 'en';
}
