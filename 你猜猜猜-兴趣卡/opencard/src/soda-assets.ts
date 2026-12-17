export type SodaId = "cola" | "lemon" | "soda" | "grape" | "peach" | "lime";

export interface SodaFlavor {
  id: SodaId;
  name: string;
  src: string;
}

export const SODA_KEY_ART =
  "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/imagex-q75/10375a14f038.jpg";
export const SODA_CRATE_CLOSED =
  "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/imagex-q75/9c1aa481702f.jpg";
export const SODA_CRATE_OPEN =
  "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/imagex-q75/0d7e49675c7d.jpg";

export const SODA_FLAVORS: SodaFlavor[] = [
  {
    id: "cola",
    name: "经典可乐",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/89aefb3507fb.png",
  },
  {
    id: "lemon",
    name: "柠檬苏打",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/b3700af81b57.png",
  },
  {
    id: "soda",
    name: "蓝莓汽水",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/df476ba518a5.png",
  },
  {
    id: "grape",
    name: "葡萄气泡",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/77b8ef6542a6.png",
  },
  {
    id: "peach",
    name: "蜜桃气泡",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/85516776fa39.png",
  },
  {
    id: "lime",
    name: "青柠罐头",
    src: "https://lf-aihub.douyinpic.com/obj/developer/card_7720162862051805967_ext/12e77680209f.png",
  },
];

export const SODA_FLAVOR_MAP: Record<SodaId, SodaFlavor> = {
  cola: SODA_FLAVORS[0],
  lemon: SODA_FLAVORS[1],
  soda: SODA_FLAVORS[2],
  grape: SODA_FLAVORS[3],
  peach: SODA_FLAVORS[4],
  lime: SODA_FLAVORS[5],
};
