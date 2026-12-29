// What a club sees. Defaults are today's values; a club site sets its own.
export const BRAND = (import.meta.env.VITE_BRAND_NAME as string | undefined)?.trim() || "DateTheMoment"
export const BRAND_TAGLINE = (import.meta.env.VITE_BRAND_TAGLINE as string | undefined)?.trim() || "THE PLATFORM"
export const BUSINESS_EMAIL = ((import.meta.env.VITE_BUSINESS_EMAIL as string | undefined)?.trim() || "contact@datethemoment.com").toLowerCase()
