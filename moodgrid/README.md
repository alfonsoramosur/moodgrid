# Moodgrid

Pega el link de un tablero **público** de Pinterest (o sube imágenes), ordénalas en una grilla y descárgala como **JPG**, **ZIP** o **PDF**.

## Distribuciones
- **Modular**: cada imagen ocupa un espacio según su proporción y su *tamaño* (S, M, L, XL, XXL). La grilla se acomoda y rellena la página.
- **Filas adaptables / Columnas (masonry)**: respetan las proporciones y llenan la página.
- **Cuadrícula uniforme**: columnas × filas fijas; las imágenes grandes ocupan 2×2 o 3×3 celdas.
- "Pines por página" reparte en varias páginas (PDF multipágina / ZIP de JPG).

## Editar
- Arrastra un pin sobre la vista previa: la grilla se reacomoda en vivo.
- Clic en un pin = seleccionarlo. Aparece su panel:
  - **Ancho / Alto** con − y +, o arrastrando los tiradores del borde derecho, inferior o la esquina en todos los modos: en Modular y Cuadrícula cambia las celdas que ocupa; en Filas y Columnas cambia la forma de la celda (1.5× = 50 % más).
  - **Zoom** 0.5×–4× (también con la rueda del mouse sobre el pin seleccionado).
  - **Encuadre**: activa y arrastra dentro de la celda para mover la imagen.
  - **Restablecer** y ✕ para quitar (también `Supr`).
- En la bandeja inferior puedes reordenar, mezclar o reactivar pines.

## Ejecutar en tu computadora
En Mac: doble clic en `Iniciar Moodgrid.command` (la primera vez: clic derecho → Abrir). Necesita Node 18+.
O en Terminal dentro de la carpeta: `node server.js` y abrir http://localhost:3000
Modo de prueba sin Pinterest: `MOCK=1 node server.js`

## Publicar como web (Vercel, gratis)
Sube la carpeta a GitHub e impórtala en vercel.com/new (sin configuración), o usa la CLI: `vercel --prod`.
`/api/board` y `/api/img` son funciones serverless; `public/` es la interfaz.

## Limitaciones
- Solo tableros públicos. Pinterest no ofrece una forma oficial de leerlos y puede cambiar sin aviso.
- Pinterest a veces bloquea IPs de servidores en la nube: si en la web publicada no carga un tablero pero en tu computadora sí, usa la versión local o sube las imágenes.
- En Vercel las imágenes originales de más de ~4 MB se sirven en un tamaño menor.
