// Public asset IDs from the approved official Meta inbox binding.
export const officialFacebookUrl = 'https://www.facebook.com/1444015505466912';
export const officialPhoneId = '1495328603655136';

export function officialWhatsAppNumber(phoneId?: string, displayNumber?: string) {
  if (phoneId !== officialPhoneId) return null;
  const number = displayNumber?.trim().replace(/^\+/, '').replace(/[ ()-]/g, '');
  if (!number || !/^[1-9]\d{6,14}$/.test(number)) return null;
  // Meta object IDs and the retired agency sender are not public destinations.
  return ['8801321586501',officialPhoneId,'1124770890155238','1712145657110928','1444015505466912'].includes(number) ? null : number;
}

export function officialWhatsAppUrl(number: string, message?: string) {
  return 'https://wa.me/' + number + (message ? '?text=' + encodeURIComponent(message) : '');
}
