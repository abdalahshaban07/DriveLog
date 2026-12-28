// Lazy boundary: pdfmake is one on-demand chunk, kept out of page loads and the
// service-worker install prefetch (matched by PDFDocument). Its own font bundle
// stays out: it carries ten fonts and a sample photo, and reports use four files.
import pdfMake from 'pdfmake-rtl/build/pdfmake';

export { pdfMake };
