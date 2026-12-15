function radioEnrollmentInactive(signal) {
    return signal?.aborted || document.visibilityState === 'hidden';
}

function radioPushRegistrationPayload(subscription, farm) {
    const {endpoint,keys} = subscription.toJSON();
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
        throw Object.assign(new Error('Browser push subscription is missing registration fields.'), {code:'PUSH_SUBSCRIPTION_INCOMPLETE'});
    }
    return {p_endpoint:endpoint,p_p256dh:keys.p256dh,p_auth:keys.auth,p_farm_code:farm,p_user_agent:navigator.userAgent};
}

/** @param {object} client Authenticated SDK. @param {AbortSignal} signal Enrollment lifetime.
 * @returns {Promise<object|null>} VAPID configuration from the current deployment. */
async function radioPushConfiguration(client, signal) {
    const production = getApplicationDisplayName() === 'AgMetric';
    const route = production ? 'prod-app-api/dispatch-push' : 'bloomscapes-communications';
    const result = await client.functions.invoke(route, {
        body:{operation:'configuration'}, signal, timeout:5000
    });
    if (result.error) {
        const status = result.error.context?.status;
        if ([404,408,429,502,503,504].includes(status) || result.error.name === 'FunctionsFetchError') return null;
        throw result.error;
    }
    const config = result.data;
    if (!config?.configured || !config.publicKey) return null;
    if (!/^[A-Za-z0-9_-]{87}$/.test(config.publicKey)) throw Error('Invalid radio push configuration.');
    return config;
}

/** @param {object} options Gesture and cancellation options. @returns {Promise<boolean>} Confirmed registration. */
async function registerCurrentBloomscapesRadioDevice(options={}) {
    const {signal}=options;
    if (radioEnrollmentInactive(signal) || bloomscapesCommAccess('walkie')!==true) return false;
    const farm=getBloomscapesFarm();
    let permission=Notification.permission;
    if(permission==='default' && options.prompt)permission=await Notification.requestPermission();
    if(permission!=='granted')return false;
    const {client,owner}=await requireBloomscapesSession();
    if (radioEnrollmentInactive(signal)) return false;
    const config=await radioPushConfiguration(client,signal);
    if (!config || radioEnrollmentInactive(signal)) return false;
    const registration=await window.withBootDeadline(navigator.serviceWorker.ready);
    if(!registration?.pushManager || radioEnrollmentInactive(signal))return false;
    const bytes=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0));
    let subscription=await registration.pushManager.getSubscription();
    if (radioEnrollmentInactive(signal)) return false;
    if (subscription && String(new Uint8Array(subscription.options.applicationServerKey))!==String(bytes)) {
        // An existing endpoint can also carry dispatch alerts. Never invalidate it in background enrollment.
        return false;
    }
    if (radioEnrollmentInactive(signal)) return false;
    subscription ||= await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
    if (!subscription || radioEnrollmentInactive(signal)) return false;
    await requireBloomscapesOwner(owner);
    if (radioEnrollmentInactive(signal) || farm!==getBloomscapesFarm() || bloomscapesCommAccess('walkie')!==true) return false;
    const saved=await bloomscapesRadioRpc(client,'gnc_register_walkie_push',radioPushRegistrationPayload(subscription,farm));
    if (saved!==true) throw Error('Radio notification registration was not confirmed.');
    return true;
}

/** @param {object} options Device subscription options. @returns {Promise<boolean>} Whether enrollment was saved. */
async function subscribeCurrentDeviceForPush(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    if (!isPushSupported() || !currentUser || !getPushPromptUserScope()) return false;
    if (window.GncBloomscapesEnvironment?.projectRef==='kzrnyjsosryejjejliii') return registerCurrentBloomscapesRadioDevice(opts);
    if (!PUSH_VAPID_PUBLIC_KEY) {
        console.warn('Push notifications are not configured. Add a VAPID public key first.');
        return false;
    }
    const reg = await window.withBootDeadline(navigator.serviceWorker.ready);
    if (!reg) return false;
    let permission = Notification.permission;
    if (permission === 'default' && opts.prompt) {
        permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') return false;
    hideMobilePushEnablePrompt();
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription || opts.force) {
        if (subscription && opts.force) {
            try { await subscription.unsubscribe(); } catch { globalThis.reportHandledRuntimeIssue?.("subscribeCurrentDeviceForPush", 'HANDLED_OPERATION_FAILURE'); }
        }
        subscription = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: pushPublicKeyToUint8Array(PUSH_VAPID_PUBLIC_KEY)
        });
    }
    if (subscription && subscription.endpoint) currentPushSubscriptionEndpoint = String(subscription.endpoint || '').trim();
    const persisted = await persistPushSubscription(subscription);
    if (persisted && isCellularPushDevice()) markMobilePushRefreshComplete();
    return persisted;
}

/** @param {object} options Login gesture options. @returns {Promise<boolean>} Whether the user granted permission. */
function primePushPermissionFromLoginGesture(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    if (!isPushSupported()) return Promise.resolve(false);
    if (!opts.allowBeforeUserScope && (!currentUser || !getPushPromptUserScope())) return Promise.resolve(false);
    if (Notification.permission !== 'default') return Promise.resolve(Notification.permission === 'granted');
    return Notification.requestPermission().then((permission) => permission === 'granted').catch(() => false);
}

