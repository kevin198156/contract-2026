/* Coordinate system: PDF page points, origin bottom left. Dates use ROC yyyy/mm/dd. */
async function markPdf(PDFLib, original, signature, slots, date) {
  const doc = await PDFLib.PDFDocument.load(original, {updateMetadata:false});
  const parsed = (await PDFLib.PngEmbedder.for(signature)).image;
  let ink = 0, left = parsed.width, top = parsed.height, right = 0, bottom = 0;
  for (let y = 0; y < parsed.height; y++) for (let x = 0; x < parsed.width; x++) {
    const i = y * parsed.width + x;
    const rgb = parsed.rgbChannel;
    if ((!parsed.alphaChannel || parsed.alphaChannel[i] > 80) && Math.min(rgb[3*i],rgb[3*i+1],rgb[3*i+2]) < 180) {
      ink++; left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
  }
  if (ink < 150 || right-left < 35 || bottom-top < 10) throw Error('請完成可辨識的手寫簽名');
  const image = await doc.embedPng(signature);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  if (slots.length !== 2 || new Set(slots.map(x=>x.page)).size !== 2) throw Error('Invalid signature configuration');
  for (const slot of slots) {
    const page = doc.getPage(slot.page-1);
    const {width,height}=page.getSize();
    if (page.getRotation().angle !== 0 || (slot.pageSize && (Math.abs(width-slot.pageSize[0])>1 || Math.abs(height-slot.pageSize[1])>1))) throw Error('Invalid PDF page');
    const dateBoxes=slot.dateFields||[slot.date];
    if (dateBoxes.length!==1 && dateBoxes.length!==3) throw Error('Invalid date configuration');
    for (const box of [slot.signature,...dateBoxes]) {
      if (!Array.isArray(box)||box.length!==4||box.some(n=>!Number.isFinite(n)||n<0)||box[2]<=0||box[3]<=0||box[0]+box[2]>width||box[1]+box[3]>height) throw Error('Invalid signature area');
    }
    const [x,y,w,h] = slot.signature;
    const scale = Math.min(w/image.width,h/image.height);
    page.drawImage(image,{x:x+(w-image.width*scale)/2,y:y+(h-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
    const dateParts=dateBoxes.length===3?date.split('/'):[date];
    for(let i=0;i<dateBoxes.length;i++){
      const [dx,dy,dw,dh]=dateBoxes[i],text=dateParts[i];
      const size = Math.min(dh-2,11,(dw-2)/font.widthOfTextAtSize(text,1));
      page.drawRectangle({x:dx,y:dy,width:dw,height:dh,color:PDFLib.rgb(1,1,1)});
      page.drawText(text,{x:dx+(dw-font.widthOfTextAtSize(text,size))/2,y:dy+(dh-size)/2,size,font,color:PDFLib.rgb(.04,.08,.14)});
    }
  }
  return new Uint8Array(await doc.save({useObjectStreams:true,addDefaultPage:false,objectsPerTick:Infinity}));
}
if (typeof module !== 'undefined') module.exports = markPdf;
