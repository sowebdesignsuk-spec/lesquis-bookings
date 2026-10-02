/**
 * Which copy of the app is this? Production is the live site; "preview" is the staging copy
 * (and any other preview deployment), which has its own database and must never contact
 * real customers or send conversions to ad platforms.
 */
export const isStaging = () => process.env.VERCEL_ENV === "preview";
