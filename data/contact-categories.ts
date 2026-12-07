export const contactCategories = ["Partnerships", "Business", "Media", "General enquiry"] as const;
export type ContactCategory = typeof contactCategories[number];

export const partnershipEnquiryPath = "/contact?category=partnerships";

export function allowsEmailFollowUp(category: string) {
  return ["partnerships", "business"].includes(category.trim().toLowerCase());
}
