# Bildeprompter til Gymscreener-magasinet

Denne filen inneholder prompter til ChatGPT sin bildegenerator. Alle prompter bygger på samme stilord, så bildene passer sammen. Endre stilordene bare hvis du vil endre hele stilen.

## Slik gjør du

1. Lim inn én prompt om gangen i ChatGPT.
2. Last ned bildet.
3. Lagre det i `public/img/` i repoet med nøyaktig filnavnet som står under bildet. JPG er anbefalt og beholder `.jpg`-navnet. WebP går også bra, men da må du si ifra til Claude og bruke endelsen `.webp`.
4. Si ifra til Claude når du er ferdig.

Nettsiden fungerer uten bildene. Der bildene mangler, vises typografi i stedet, så du kan legge dem til gradvis.

Hvis ChatGPT lager et annet format enn det som står ved bildet, beskjær det til riktig format (16:9 eller 4:5) og skaler til oppgitt størrelse.

---

## 1. Forsidebilde

- **Filnavn:** `cover.jpg`
- **Format:** 16:9, liggende (1792x1024)
- **Brukes:** Stort forsidebilde (hero) øverst på forsiden. Plass til forsidetittel på venstre side.

```
Editorial magazine still-life photography, a large unbranded protein tub tipped over on its side with white powder spilling out like an avalanche, a plain metal scoop, a few coins and a crumpled blank receipt with no writing, on a saturated signal-red (#e0301e) seamless paper backdrop, generous empty space on the left third for a large headline, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded packaging only. 16:9 landscape.
```

---

## 2. Plan-artikkel

- **Filnavn:** `plan.jpg`
- **Format:** 16:9, liggende (1792x1024)
- **Brukes:** Illustrasjon til artikkelen om hvor lenge lageret ditt varer.

```
Editorial magazine still-life photography, a tidy row of unbranded supplement jars and pouches arranged from small to large like a bar chart, placed beside a paper wall calendar with blank pages and no printed numbers, on a flat acid-yellow (#f2ff3d) seamless paper backdrop, generous empty space above for headline text, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 16:9 landscape.
```

---

## 3. Kategori: protein

- **Filnavn:** `cat-protein.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for protein på forsiden og kategorisiden.

```
A heap of protein powder with a plain metal scoop resting on top, on a cream (#f3efe6) seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, coloured seamless paper backdrop, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 4. Kategori: kreatin

- **Filnavn:** `cat-kreatin.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for kreatin.

```
Fine white crystalline creatine powder in a small clear glass bowl with a tiny measuring spoon beside it, on a cobalt blue seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 5. Kategori: pre-workout

- **Filnavn:** `cat-pwo.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for pre-workout.

```
Neon-pink pre-workout drink splashing dramatically out of a plain unbranded shaker bottle, on a black seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 6. Kategori: aminosyrer

- **Filnavn:** `cat-aminosyrer.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for aminosyrer.

```
Colourful powder dissolving in a clear glass of water, forming clouds of colour rising through the liquid, on a mint-green seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 7. Kategori: gainer

- **Filnavn:** `cat-gainer.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for gainer.

```
An oversized plain unbranded bag of powder, spilling slightly, surrounded by rolled oats and fresh bananas, on a warm orange seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 8. Kategori: barer

- **Filnavn:** `cat-barer.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for proteinbarer.

```
A stack of unwrapped protein bars, some cut in half to show the chewy texture and layers inside, on a chocolate-brown seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 9. Kategori: drikker

- **Filnavn:** `cat-drikke.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for ferdige proteindrikker.

```
Unbranded cans and bottles of protein drink standing on crushed ice with condensation droplets, on a cold blue seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

## 10. Kategori: vitaminer

- **Filnavn:** `cat-vitaminer.jpg`
- **Format:** 4:5, stående (1024x1280)
- **Brukes:** Kategorikort for vitaminer og kosttilskudd i kapsel- og tablettform.

```
Capsules, golden softgel omega-3 pearls and round tablets scattered in a loose geometric arrangement, on a sage-green seamless paper backdrop, editorial magazine still-life photography, hard direct flash, crisp shadows, slight film grain, saturated but natural colour, generous empty space for headline text, shot on medium format. No text, letters, numbers, logos, brand names or labels of any kind, no people or faces, not a glossy AI 3D render look, plain unbranded containers only. 4:5 portrait.
```

---

## 11. Sidebakgrunn (tekstur)

- **Filnavn:** `texture-paper.jpg`
- **Format:** Kvadrat (1024x1024)
- **Brukes:** Bakgrunn for sidene, legges over med lav opasitet. Skal være nesten usynlig bak teksten.

```
Seamless off-white newsprint paper texture with subtle fibres and faint grain, very low contrast, flat even lighting, editorial magazine paper, shot on medium format, slight film grain. No text, letters, images, logos, patterns or shadows, not a glossy AI 3D render look. Square 1:1 format.
```
