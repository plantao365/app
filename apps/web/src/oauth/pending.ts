/** Pedido de autorização a retomar depois do login (o SSO volta sempre para a raiz). */
const KEY = 'p365.oauthRequest';

export const rememberOAuthRequest = (id: string) => sessionStorage.setItem(KEY, id);
export const pendingOAuthRequest = () => sessionStorage.getItem(KEY);
export const forgetOAuthRequest = () => sessionStorage.removeItem(KEY);
