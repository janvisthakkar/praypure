import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  getDistributors, registerDistributor, registerRetailer, registerSalesman,
  type Profile, type Retailer,
} from './api';
import { colour, errorMessage, loginFromPhoneOrEmail, phoneValidationHint, validateIndianPhone } from './format';
import { useRecords } from './useRecords';
import { BackButton, Button, Feedback, ListError, useKeyboardHeight } from './ui';
import { Dropdown } from './Dropdown';

type Party = 'salesman' | 'distributor' | 'dealer';

export function OnboardingScreen({
  profile, initialKind, onClose, onRegistered,
}: {
  profile: Profile;
  initialKind?: Party;
  onClose: () => void;
  onRegistered?: (retailer: Retailer) => void;
}) {
  const [kind, setKind] = useState<Party | ''>(initialKind ?? (profile.role === 'admin' ? '' : 'dealer'));
  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');
  const [territory, setTerritory] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [login, setLogin] = useState(kind === 'salesman' || kind === 'distributor');
  const [distributorId, setDistributorId] = useState(profile.distributor_id ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [requestId, setRequestId] = useState(randomUUID);
  const chooseDistributor = profile.role === 'admin' || profile.role === 'salesman';
  const loadDistributors = useCallback(() => chooseDistributor ? getDistributors() : Promise.resolve([]), [chooseDistributor]);
  const distributors = useRecords(loadDistributors);
  const selectedDistributor = distributorId || (distributors.records.length === 1 ? distributors.records[0].id : '');
  const needsLogin = kind === 'salesman' || kind === 'distributor' || login;

  async function save() {
    if (!kind || busy) return;
    if (!name.trim()) {
      setFailed(true);
      setMessage(kind === 'dealer' ? 'Enter the shop name.' : 'Enter the name.');
      return;
    }
    if ((kind === 'salesman' || kind === 'dealer') && !selectedDistributor) {
      setFailed(true);
      setMessage('Choose the distributor this person works with.');
      return;
    }
    const phoneCheck = validateIndianPhone(phone, needsLogin);
    if (!phoneCheck.ok) {
      setFailed(true);
      setMessage(phoneCheck.error);
      return;
    }
    if (needsLogin && password.length < 8) {
      setFailed(true);
      setMessage('Enter a temporary password of at least 8 characters.');
      return;
    }
    let loginEmail = '';
    try {
      if (needsLogin) loginEmail = loginFromPhoneOrEmail(phoneCheck.digits);
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, 'Enter a valid 10-digit phone number'));
      return;
    }
    setBusy(true);
    setFailed(false);
    setMessage('');
    try {
      if (kind === 'distributor') {
        await registerDistributor({
          requestId, name: name.trim(), business: business.trim() || null, phone: phoneCheck.normalized,
          address: address.trim() || null, territory: territory.trim() || null, email: loginEmail, password,
        });
      } else if (kind === 'salesman') {
        await registerSalesman({
          requestId, name: name.trim(), phone: phoneCheck.normalized, distributorId: selectedDistributor,
          email: loginEmail, password,
        });
      } else {
        const id = await registerRetailer({
          requestId, distributorId: selectedDistributor, name: name.trim(), phone: phoneCheck.normalized,
          area: area.trim() || null, address: address.trim() || null,
          email: needsLogin ? loginEmail : null, password: needsLogin ? password : null,
        });
        onRegistered?.({
          id, name: name.trim(), phone: phoneCheck.normalized, address: address.trim() || null,
          area: area.trim() || null, distributor_id: selectedDistributor, provisional: profile.role !== 'admin',
        });
      }
      setPassword('');
      setRequestId(randomUUID());
      setFailed(false);
      setMessage(needsLogin
        ? `${name.trim()} can sign in with mobile ${phoneCheck.digits} and the temporary password you set. Tell them the password now; it will not be shown again.`
        : `${name.trim()} is registered. They do not have a login yet.`);
      setName('');
      setBusiness('');
      setPhone('');
      setArea('');
      setAddress('');
      setEmail('');
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, 'Could not save this record. Apply the onboarding database update if this is the first attempt.'));
    } finally {
      setBusy(false);
    }
  }

  const kbHeight = useKeyboardHeight();
  return (
    <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>
        {kind === 'salesman' ? 'Add a salesman' : kind === 'distributor' ? 'Add a distributor' : kind === 'dealer' ? 'Register a shop' : 'Add someone'}
      </Text>
      {!initialKind && profile.role === 'admin' && !kind ? (
        <View style={styles.group}>
          <Button label="Salesman" onPress={() => { setKind('salesman'); setLogin(true); }} />
          <Button label="Distributor" onPress={() => { setKind('distributor'); setLogin(true); }} />
          <Button label="Retailer or dealer" onPress={() => { setKind('dealer'); setLogin(false); }} />
        </View>
      ) : null}
      {kind ? (
        <View style={styles.group}>
          <Field label={kind === 'dealer' ? 'Shop name' : 'Name'} value={name} onChange={setName} />
          {kind === 'distributor' ? <Field label="Business name" value={business} onChange={setBusiness} /> : null}
          <Field label={needsLogin ? 'Phone (10 digits)' : 'Phone (10 digits, optional)'} value={phone} onChange={setPhone} keyboard="phone-pad" errorText={phoneValidationHint(phone)} />
          {kind === 'dealer' ? <Field label="Area" value={area} onChange={setArea} /> : null}
          {kind === 'dealer' || kind === 'distributor' ? <Field label="Address" value={address} onChange={setAddress} /> : null}
          {kind === 'distributor' ? <Field label="Territory" value={territory} onChange={setTerritory} /> : null}
          {(kind === 'salesman' || kind === 'dealer') && chooseDistributor ? (
            <>
              <ListError error={distributors.error} onRetry={() => void distributors.reload()} />
              <Dropdown
                label="Distributor"
                onChange={setDistributorId}
                options={distributors.records.map(item => ({ value: item.id, label: item.business_name || item.name }))}
                placeholder="Select a distributor"
                value={selectedDistributor}
              />
            </>
          ) : null}
          {kind === 'dealer' ? (
            <Button label={login ? 'Shop login enabled' : 'Add a login for this shop'} onPress={() => setLogin(value => !value)} quiet />
          ) : null}
          {needsLogin ? (
            <>
              <Field label="Temporary password" value={password} onChange={setPassword} secure />
              <Text style={styles.meta}>They sign in with the mobile number above and this password. No email is required.</Text>
            </>
          ) : null}
          <Button label={busy ? 'Saving…' : 'Save'} disabled={busy} onPress={() => void save()} />
        </View>
      ) : null}
      {message ? <Feedback text={message} error={failed} /> : null}
    </ScrollView>
  );
}

function Field({ label, value, onChange, secure = false, keyboard = 'default', errorText = '' }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secure?: boolean;
  keyboard?: 'default' | 'email-address' | 'phone-pad';
  errorText?: string;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={keyboard === 'email-address' ? 'none' : 'words'}
        autoCorrect={false}
        keyboardType={keyboard}
        maxLength={secure ? 72 : keyboard === 'phone-pad' ? 20 : 500}
        onChangeText={onChange}
        secureTextEntry={secure}
        style={styles.input}
        value={value}
      />
      {errorText ? <Text style={styles.phoneErr}>{errorText}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  label: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  meta: { color: colour.muted, fontSize: 14, lineHeight: 20 },
  group: { gap: 8 },
  input: { minHeight: 48, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 16, paddingHorizontal: 12 },
  choice: { minHeight: 48, justifyContent: 'center', borderColor: colour.outline, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, backgroundColor: colour.paper },
  choiceOn: { backgroundColor: colour.accent, borderColor: colour.brand },
  choiceText: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  phoneErr: { color: colour.error, fontSize: 13, fontWeight: '600' },
});
