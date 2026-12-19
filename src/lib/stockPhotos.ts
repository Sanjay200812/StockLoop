/**
 * Photos for the listings that were on the site before sellers could add their own.
 * Matched by listing id, so they never spill onto new listings: a new listing
 * shows its seller's photo, or the item's emoji when it has none.
 * The photos are free to use commercially (Pexels licence, CC0 or public domain).
 */
const BY_LISTING: Record<string, string> = {
  'd7bd00d3-0b5b-40a7-9d2f-d0924ceb59a9': 'basmati', // basamathi rice
  '525b573a-69c6-4d37-9684-930eaa5fcde9': 'bath-soap', // Bath soap (pack of 4)
  'f0eccf47-c166-4fb3-a4f0-bc34b8c73edc': 'bath-soap', // Bath soap (pack of 4)
  '5f72e9df-ef72-4130-8114-bf675eed97c0': 'bath-soap', // Bath soap (pack of 4)
  'c1a67f56-d33e-47df-83b9-affa8d2031a6': 'rice', // BPT raw rice (26 kg bag)
  'fece5a65-cb8b-4eb6-8dbb-e5e580f64af6': 'rice', // BPT raw rice (26 kg bag)
  'b3bc5673-e8e7-4d20-a001-ba90acd077cf': 'carry-covers', // Carry covers, medium (1 kg)
  'd9c481b7-7a21-478b-a43f-4c131a1ab5ea': 'chocolates', // Chocolates (56 per pack)
  '11092290-446f-4a2b-b528-ad1d4e29f6a7': 'toor', // Dal (70per pack)
  '8332c3b4-b59b-45d6-9b1e-0f95c535253f': 'toor', // Dal (70per pack)
  'a0ebc7c3-d536-4e5c-aa92-57324352f3e8': 'detergent', // Detergent powder (1 kg)
  '6d0fa63e-11a0-4918-8d68-0f657ab0accf': 'detergent', // Detergent powder (1 kg)
  'e47549e6-2e39-4718-a58d-d1cec2d502f4': 'detergent', // Detergent powder (1 kg)
  '48eeafcf-c16e-48dc-aa41-c06daa3955ea': 'dishwash', // Dishwash bars (pack of 3)
  '8ed3a69f-96d2-4e0c-9719-28e7815cff4a': 'red-chillies', // Dry red chillies (Teja)
  '7b57b3fb-1bd9-40c4-995c-87ef245afbc1': 'biscuits', // Glucose biscuits (carton of 48)
  'fbbd08f7-e9a7-48ca-92c8-92243279795e': 'biscuits', // Glucose biscuits (carton of 48)
  'bb14b222-9bd9-45a7-bdd6-683a91847add': 'biscuits', // Glucose biscuits (carton of 48)
  '439290e5-ead8-473a-bc25-314f128c5e1e': 'chikki', // Groundnut chikki (box of 24)
  'e94839a1-5c3d-4f66-8036-be9d33a8e200': 'chikki', // Groundnut chikki (box of 24)
  '90669f46-830d-4025-9ed4-02172215369d': 'oil', // Groundnut oil (1 L)
  '77d20e35-b480-414d-805e-812f30010960': 'oil', // Groundnut oil (1 L)
  'c3d750c4-1d28-4b85-a4dc-327c02a2260c': 'oil', // Groundnut oil (1 L)
  'd1fa243e-9131-4541-89dc-10d20435e84f': 'chilli-powder', // Guntur red chilli powder
  'd28fa0c6-7b68-4f9a-a886-b32e8af68378': 'chilli-powder', // Guntur red chilli powder
  '3120c225-fb19-4157-912f-895d7988fac1': 'salt', // Iodised salt (1 kg)
  '1cf5f189-8a9c-4454-b744-352fa61ab739': 'salt', // Iodised salt (1 kg)
  '30b521f5-237d-43c7-8958-2f3daf0ef2a5': 'jeera', // Jeera (cumin)
  'e8455c56-35a9-4f85-8abb-9cdb78f840f1': 'bread', // Milk bread (400 g)
  'dbbdc645-2f42-4b23-97ec-2bbfb8bf8e51': 'moong', // Moong dal
  'dc7d65bc-c86a-44ca-97e8-f4fa5f7c170b': 'moong', // Moong dal
  '7bd802d8-e0d2-444e-b37e-25a901dd88b0': 'mustard', // Mustard seeds
  'ba4164b3-0778-483d-8ca0-b10323252d7c': 'mustard', // Mustard seeds
  'c73fb9f0-3c22-48d5-a75f-848d0173caac': 'paper-cups', // Paper tea cups (pack of 100)
  'c81ecc32-e43c-4e03-bf6d-c7e4804b9043': 'paper-cups', // Paper tea cups (pack of 100)
  '69ed03d0-6aa4-4247-9d8e-ee05a5c16cd5': 'rusk', // Rusk (1 kg)
  'c7420f81-ebd7-4eee-b4a4-98fcb3acbaa5': 'shampoo', // Shampoo sachets (strip of 16)
  '3486c656-f083-4c74-967d-2335d41c6e60': 'shampoo', // Shampoo sachets (strip of 16)
  'ba2e5bac-27fe-43c9-a984-4f06f87c7219': 'soda', // Soda bottles (crate of 24)
  '49b642e4-ed90-46b4-9ce4-adfad75e2a24': 'rice', // Sona Masoori rice (25 kg bag)
  'e870810e-60ed-4680-a943-118af7f26598': 'mixture', // Spicy mixture (1 kg)
  '45b48ccc-4435-4d66-a863-c19b627c3bbd': 'mixture', // Spicy mixture (1 kg)
  '3ba7a477-551c-4d3d-b612-8c7e5e97ba04': 'sugar', // Sugar
  '975a31e8-5ddf-4945-a922-85c1151c03fe': 'sugar', // Sugar
  '85773cc9-ac9e-4ff9-84d5-c30e4b81ee35': 'oil', // Sunflower oil (1 L pouch)
  '19c2075c-4fa8-45a2-b705-3088dd3dd6f0': 'oil', // Sunflower oil (1 L pouch)
  'e4a4e896-cd16-4e96-972c-83f951fe2061': 'oil', // Sunflower oil (1 L pouch)
  '26f1aa3f-a4bf-48c7-bddd-8ee8ac488a34': 'tamarind', // Tamarind (seedless)
  'c867cff0-aac9-440b-9ff2-7f4dabdc5589': 'tea', // Tea powder (1 kg)
  '13dee218-c093-4036-86ea-159a57b87d32': 'tea', // Tea powder (1 kg)
  'bb96f43c-cf50-4077-9f0e-318b6bb58d30': 'tea', // Tea powder (1 kg)
  '97b1dd8c-cc59-4385-88c1-57506b2545c2': 'toor', // Toor dal
  'd06702d6-b7c3-4a85-98d6-986b5e9385cf': 'toor', // Toor dal
  '69886483-53e5-45d7-815b-aa2dd1f7e2f5': 'toor', // Toor dal
  '5881edfc-1fd1-4e0b-8836-9d40c17c0b9d': 'turmeric', // Turmeric powder
  'eea3d8bb-d137-4f5a-8292-98e1ad91f5f6': 'atta', // Wheat atta (10 kg bag)
};

export function stockPhoto(listingId: string): string | null {
  const key = BY_LISTING[listingId];
  return key ? `/stock/${key}.webp` : null;
}
