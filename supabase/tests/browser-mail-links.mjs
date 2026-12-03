// Run via local-auth-stack.mjs TOOL_DIRECTORY --mail-check on a built site.
// SMTP messages stay inside the local fixture process. The browser uses the real site and GoTrue.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';

const {chromium}=createRequire(new URL('../../web/package.json',import.meta.url))('playwright');

export async function checkMailLinks({site,inbox}) {
  assert.equal(new URL(site).hostname,'127.0.0.1');
  const email='mail-'+randomBytes(12).toString('hex')+'@example.invalid';
  const password=randomBytes(24).toString('hex'),newPassword=randomBytes(24).toString('hex');
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL});
  const consumed=new Set();
  async function freshPage(){
    const context=await browser.newContext();
    await context.route('**/*',route=>new URL(route.request().url()).origin===site ? route.continue() : route.abort());
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  }
  async function form(page, initialPassword=password){
    await page.goto(site);
    await page.locator('#auth-open').click();
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(initialPassword);
  }
  async function requestMail(page,button,path){
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='POST'),
      page.locator(button).click()
    ]);
    assert.ok(response.ok(),path+' rejected with HTTP '+response.status());
    assert.equal(new URL(response.url()).searchParams.get('redirect_to'),site);
  }
  async function verifyMail(type){
    let message;
    for(let i=0;i<80 && !message;i++){
      message=inbox.find(item=>!consumed.has(item) && item.to.includes(email));
      if(message) consumed.add(message);
      else await delay(100);
    }
    assert.ok(message,'Expected local SMTP message for '+type);
    const page=await freshPage();
    const links=await page.evaluate(html=>Array.from(new DOMParser().parseFromString(html,'text/html').querySelectorAll('a[href]'),a=>a.getAttribute('href')),message.html);
    const link=links.map(value=>new URL(value)).find(url=>url.origin===site && url.pathname==='/auth/v1/verify');
    assert.ok(link,'Message contains a verify link on the test site');
    assert.equal(link.searchParams.get('type'),type);
    assert.equal(link.searchParams.get('redirect_to'),site);
    const verify=page.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/verify');
    // Playwright navigation errors may contain the tokenized URL; keep it private.
    await page.goto(link.href).catch(()=>{throw Error('Navigation from the local verification email failed');});
    const response=await verify;
    assert.ok([302,303,307].includes(response.status()),'GoTrue must redirect a valid email link');
    const destination=new URL(await response.headerValue('location'));
    assert.equal(destination.origin,site);
    assert.equal(destination.pathname,'/');
    const fields=new URLSearchParams(destination.hash.slice(1));
    assert.ok(fields.has('access_token') && fields.get('type')===type,'Verification returns an authorized callback of the expected type');
    await page.waitForFunction(expected=>document.querySelector('#identity')?.textContent===expected,email);
    return page;
  }
  try{
    const signup=await freshPage();await form(signup);
    await requestMail(signup,'#register','/auth/v1/signup');
    await signup.context().close();
    const confirmed=await verifyMail('signup');
    assert.equal(await confirmed.locator('#recovery-dialog').isVisible(),false);
    await confirmed.context().close();

    const recovery=await freshPage();await form(recovery);
    await requestMail(recovery,'#reset','/auth/v1/recover');
    await recovery.context().close();
    const reset=await verifyMail('recovery');
    await reset.locator('#recovery-dialog').waitFor({state:'visible'});
    await reset.locator('#new-password').fill(newPassword);
    const [updated]=await Promise.all([
      reset.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/user' && r.request().method()==='PUT'),
      reset.locator('#change-password').click()
    ]);
    assert.ok(updated.ok(),'Password update failed');
    await reset.locator('#recovery-dialog').waitFor({state:'hidden'});
    await reset.context().close();
    for(const [candidate,shouldWork] of [[password,false],[newPassword,true]]){
      const page=await freshPage();await form(page,candidate);
      const [login]=await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).pathname==='/auth/v1/token'),
        page.locator('#auth-form [type=submit]').click()
      ]);
      assert.equal(login.ok(),shouldWork);
      if(shouldWork)await page.waitForFunction(expected=>document.querySelector('#identity')?.textContent===expected,email);
      await page.context().close();
    }
    assert.equal(consumed.size,2);
    console.log('Chrome '+browser.version()+': 2 local SMTP deliveries, signup and recovery redirect_to verified, both GoTrue links consumed in fresh contexts, password changed, old password rejected and new password accepted.');
  } finally {await browser.close();}
}
