/**
 * @param {{hide:()=>void,quit:()=>void}} actions
 */
export function createProbeKeyHandler(actions) {
 let hideOnRelease=false;
 return {
  reset(){hideOnRelease=false;},
  /** @param {{preventDefault:()=>void}} event
   * @param {{type:string,key:string,isAutoRepeat?:boolean,control?:boolean,alt?:boolean,shift?:boolean,meta?:boolean}} input */
  onInput(event,input){
   if(input.type==='keyDown'&&input.key==='Escape'){actions.quit();return;}
   if(input.key.toLowerCase()!=='p')return;
   // Cancelling keyDown prevents Electron from delivering its matching keyUp.
   if(input.type==='keyDown'){
    if(!input.isAutoRepeat)hideOnRelease=Boolean(input.control&&input.alt&&!input.shift&&!input.meta);
    return;
   }
   if(input.type!=='keyUp'||!hideOnRelease)return;
   hideOnRelease=false;event.preventDefault();actions.hide();
  },
 };
}
