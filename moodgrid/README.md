# Moodgrid

Pega el link de un tablero **público** de Pinterest (o sube imágenes), ordénalas en una cuadrícula **adaptable a la proporción de cada imagen** y descárgala como **JPG**, **ZIP** o **PDF**.

## Distribuciones
- **Adaptable · filas**: cada fila llena el ancho, las imágenes conservan su proporción y la altura de las filas se ajusta para llenar la página.
- **Adaptable · columnas (masonry)**: columnas de distinto alto que se estiran hasta el borde inferior.
- **Cuadrícula uniforme**: columnas × filas fijas.
- "Rellenar toda la página" recorta un poco para llenar; desactivado, no recorta nada y centra.
- "Pines por página": reparte en varias páginas (PDF multipágina / ZIP de JPG).

## Editar
- Arrastra un pin sobre la vista previa: la grilla se reacomoda en vivo.
- Clic en un pin = seleccionarlo; `Supr` o ✕ = quitarlo (queda atenuado en la bandeja inferior y se puede reactivar).
- En la bandeja inferior también puedes arrastrar para reordenar, mezclar o reactivar todos.

## Publicar como web (Vercel, gratis)
1. Instala la CLI una vez: `npm i -g vercel`
2. En esta carpeta: `vercel` (te pide iniciar sesión) y luego `vercel --prod`.
   (O sube la carpeta a GitHub e impórtala en vercel.com/new: no necesita configuración.)

`/api/board` y `/api/img` son funciones serverless; `public/` es la interfaz.

## Ejecutar en tu computadora
Node 18 o superior, sin instalar paquetes:

    node server.js

y abre http://localhost:3000 (no abras `index.html` con doble clic: no funcionaría la conexión).
Modo de prueba sin Pinterest: `MOCK=1 node server.js`

## Limitaciones
- Solo tableros públicos. Pinterest no ofrece una forma oficial de leerlos; se lee lo mismo que ve el navegador y puede cambiar sin aviso.
- Pinterest a veces bloquea IPs de servidores en la nube. Si en la versión publicada no carga un tablero pero en tu computadora sí, es eso: usa la versión local o sube las imágenes a mano.
- En Vercel las imágenes originales de más de ~4 MB se sirven en un tamaño menor (límite de la plataforma).
