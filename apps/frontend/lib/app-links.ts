// Posting and sign-in happen in the customer app. A production build without its
// URL has it empty, and the pages on this site serve those steps instead.
export const customerApp = process.env.NEXT_PUBLIC_CUSTOMER_APP_URL;
// Runners sign up and work in an app of their own.
export const agentApp = process.env.NEXT_PUBLIC_AGENT_APP_URL;

export const postErrandHref = customerApp ? `${customerApp}/#new` : "/request-errand";
export const signInHref = customerApp ? `${customerApp}/login` : "/auth/login";
export const signUpHref = customerApp ? `${customerApp}/signup` : "/auth/signup";
