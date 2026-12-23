if (window.isSecureContext && 'serviceWorker' in navigator) {
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(error=>{
      console.warn('Офлайн-режим недоступний.',error.message);
    });
  });
}
