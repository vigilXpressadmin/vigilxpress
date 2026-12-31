export const SITE = {
  name: "VigilXpress",
  appNames: {
    business: "VigilXpress Business",
    rider: "VigilXpress Rider",
  },
  tagline: "Local food and everyday essentials, delivered with care.",
  url: "https://vigilxpress.com",
  email: "vigilxpress@gmail.com",
  whatsapp: "2349154430373",
  whatsappDisplay: "+234 915 443 0373",
  instagram: "https://www.instagram.com/vigilxpress",
  facebook: "https://www.facebook.com/profile.php?id=61594991821249&mibextid=ZbWKwL",
  x: "",
  socialHandles: {
    instagram: "@vigilxpress",
  },
  area: "Ikenne, Sagamu, Ilisan, Iperu and Odogbolu, Ogun State",
  deliveryAreas: ["Ikenne", "Sagamu", "Ilisan", "Iperu", "Odogbolu"],
  comingLaterAreas: ["Abeokuta"],
} as const;

export const waLink = (t?: string) =>
  `https://wa.me/${SITE.whatsapp}${t ? `?text=${encodeURIComponent(t)}` : ""}`;