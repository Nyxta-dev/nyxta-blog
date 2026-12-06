export interface LegalConfig {
	name: string;
	street: string;
	city: string;
	country: string;
	email: string;
	phone: string;
}

export function getLegalConfig(): LegalConfig {
	return {
		name: (process.env.IMPRINT_NAME || '').trim(),
		street: (process.env.IMPRINT_STREET || '').trim(),
		city: (process.env.IMPRINT_CITY || '').trim(),
		country: (process.env.IMPRINT_COUNTRY || 'Deutschland').trim(),
		email: (process.env.IMPRINT_EMAIL || '').trim(),
		phone: (process.env.IMPRINT_PHONE || '').trim()
	};
}
