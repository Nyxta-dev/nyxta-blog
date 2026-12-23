export interface LegalConfig {
	name: string;
	street: string;
	city: string;
	country: string;
	email: string;
	phone: string;
}

export interface ContactConfig {
	email: string;
	phone: string;
	profiles: Array<{
		name: string;
		label: string;
		url: string;
	}>;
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

const publicProfiles: ContactConfig['profiles'] = [
	{
		name: 'Cedric Selkmann',
		label: 'linkedin.com/in/cedric-selkmann',
		url: 'https://www.linkedin.com/in/cedric-selkmann/'
	},
	{
		name: 'Tom Wieczorek',
		label: 'linkedin.com/in/tom-wiecz',
		url: 'https://www.linkedin.com/in/tom-wiecz/'
	}
];

export function authorProfileUrl(name: string): string | undefined {
	return publicProfiles.find((profile) => profile.name === name.trim())?.url;
}

export function getContactConfig(): ContactConfig {
	const legal = getLegalConfig();
	return {
		email: (process.env.CONTACT_EMAIL || legal.email).trim(),
		phone: legal.phone,
		profiles: publicProfiles
	};
}
