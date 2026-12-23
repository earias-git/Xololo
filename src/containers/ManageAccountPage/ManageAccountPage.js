import React from 'react';
import { compose } from 'redux';
import { connect } from 'react-redux';

import { useConfiguration } from '../../context/configurationContext';
import { useRouteConfiguration } from '../../context/routeConfigurationContext';

import { FormattedMessage, useIntl } from '../../util/reactIntl';
import { propTypes } from '../../util/types';
import { ensureCurrentUser } from '../../util/data';
import {
  showCreateListingLinkForUser,
  showPaymentDetailsForUser,
  initialValuesForUserFields,
  pickUserFieldsData,
} from '../../util/userHelpers';
import { pathByRouteName } from '../../util/routes';

import { isScrollingDisabled } from '../../ducks/ui.duck';

import { H3, H4, Page, UserNav, LayoutSideNavigation } from '../../components';

import TopbarContainer from '../TopbarContainer/TopbarContainer';
import FooterContainer from '../FooterContainer/FooterContainer';

import DeleteAccountForm from './DeleteAccountForm/DeleteAccountForm';

import { deleteAccount, resetPassword, updateProfile } from './ManageAccountPage.duck';
import css from './ManageAccountPage.module.css';
import PrivateDetailsForm from './PrivateDetailsForm/PrivateDetailsForm';
import TaxProfileForm from './TaxProfileForm/TaxProfileForm';
import BillingSetupPanel from './BillingSetupPanel/BillingSetupPanel';
import { PERSON_TYPES, buildTaxProfilePayload, getTaxProfile } from '../../util/xololoTaxProfile';
import { derivePersonTypeFromRegimen } from '../../util/xololoRegimenFiscal';
import { SELLER_MODES, getSellerMode } from '../../util/xololoSellerMode';

/**
 * @param {Object} props
 * @param {boolean} [props.deleteAccountInProgress] - Whether the account deletion in progress
 * @param {propTypes.currentUser} [props.currentUser] - The current user
 * @param {boolean} [props.accountDeletionConfirmed] - Whether the account has been deleted
 * @param {boolean} props.scrollingDisabled - Whether the scrolling is disabled
 * @param {Function} props.onSubmitDeleteAccount - The submit delete account function
 * @param {Function} props.onResetPassword - The reset password function
 * @param {boolean} [props.resetPasswordInProgress] - Whether the reset password is in progress
 * @param {propTypes.error} [props.resetPasswordError] - The reset password error
 * @returns {JSX.Element}
 */
export const ManageAccountPageComponent = props => {
  const config = useConfiguration();
  const routeConfiguration = useRouteConfiguration();
  const intl = useIntl();
  const {
    deleteAccountError,
    deleteAccountInProgress,
    currentUser,
    scrollingDisabled,
    onSubmitDeleteAccount,
    onResetPassword,
    onUpdateProfile,
    resetPasswordInProgress = false,
    resetPasswordError,
    updateProfileInProgress = false,
    updateProfileError,
  } = props;

  const user = ensureCurrentUser(currentUser);
  const { publicData, protectedData, privateData } = user?.attributes.profile;
  const { userType } = publicData || {};

  const { userFields, userTypes = [] } = config.user;
  const nonPublicUserFields = userFields.filter(uf => ['private', 'protected'].includes(uf.scope));
  const userTypeConfig = userTypes.find(config => config.userType === userType);

  const hasUserTypeFields =
    nonPublicUserFields.length > 0 &&
    !!nonPublicUserFields.find(
      uf =>
        !uf.userTypeConfig.limitToUserTypeIds ||
        (uf.userTypeConfig.limitToUserTypeIds &&
          uf.userTypeConfig.userTypeIds.includes(userTypeConfig?.userType))
    );

  // Currently, we don't have support for Console-defined protected user data fields.
  // If we do start supporting Console-defined protected user data fields, the
  // page where those are handled might change.
  const handleFieldSubmit = (values, userType) => {
    const profile = {
      protectedData: {
        ...pickUserFieldsData(values, 'protected', userType, userFields),
      },
      privateData: {
        ...pickUserFieldsData(values, 'private', userType, userFields),
      },
    };

    onUpdateProfile(profile);
  };

  // XOLOLO: perfil fiscal del seller — personType + hasRfc en
  // protectedData; sellerMode (store | casual_reseller) en publicData
  // porque otros contextos (motor fiscal, storefront) necesitan leerlo
  // sin privilegios.
  const taxProfile = getTaxProfile(currentUser);
  const sellerMode = getSellerMode(currentUser);
  const taxProfileInitialValues = {
    personType: taxProfile.personType,
    hasRfc: taxProfile.hasRfc,
    rfc: taxProfile.rfc || '',
    razonSocial: taxProfile.razonSocial || '',
    regimenFiscal: taxProfile.regimenFiscal || '',
    cpFiscal: taxProfile.cpFiscal || '',
    // ADR-012 Fase A — frontera: estado y municipio para catálogo.
    estadoFiscal: taxProfile.estadoFiscal || '',
    municipioFiscal: taxProfile.municipioFiscal || '',
    sellerMode: sellerMode === SELLER_MODES.CASUAL_RESELLER ? SELLER_MODES.CASUAL_RESELLER : null,
  };
  const handleTaxProfileSubmit = values => {
    const existingProtected = protectedData || {};
    const existingPublic = publicData || {};
    const isCasual = values?.sellerMode === SELLER_MODES.CASUAL_RESELLER;
    // En modo casual forzamos personType=individual sin RFC — es el
    // único shape fiscal consistente con Art. 9 IV LIVA.
    const effectiveValues = isCasual
      ? { ...values, personType: PERSON_TYPES.INDIVIDUAL, hasRfc: false }
      : values;
    onUpdateProfile({
      protectedData: {
        ...existingProtected,
        xololoTaxProfile: buildTaxProfilePayload(effectiveValues),
      },
      publicData: {
        ...existingPublic,
        sellerMode: isCasual ? SELLER_MODES.CASUAL_RESELLER : SELLER_MODES.STORE,
      },
    });
  };

  // XOLOLO 2026-12-23 — copia al perfil fiscal los datos leídos de la
  // Constancia (fuente autoritativa del régimen, ADR-010).
  const handleApplyCsf = csf =>
    handleTaxProfileSubmit({
      ...taxProfileInitialValues,
      sellerMode: null,
      hasRfc: true,
      rfc: csf.rfc,
      razonSocial: csf.razonSocial,
      regimenFiscal: csf.regimenFiscal,
      cpFiscal: csf.cpFiscal,
      personType: derivePersonTypeFromRegimen(csf.regimenFiscal),
    });

  const handleDeleteSubmit = values => {
    // Get password from form, use it to delete the user account
    const { currentPassword } = values;

    return onSubmitDeleteAccount(currentPassword).then(() => {
      const path = pathByRouteName('LandingPage', routeConfiguration);

      // Enforce full page load against LandingPage route
      if (typeof window !== 'undefined') {
        window.location = path;
      }
    });
  };

  const title = intl.formatMessage({ id: 'ManageAccountPage.title' });

  const showManageListingsLink = showCreateListingLinkForUser(config, currentUser);
  const { showPayoutDetails, showPaymentMethods } = showPaymentDetailsForUser(config, currentUser);
  const accountSettingsNavProps = {
    currentPage: 'ManageAccountPage',
    showPaymentMethods,
    showPayoutDetails,
  };

  return (
    <Page title={title} scrollingDisabled={scrollingDisabled}>
      <LayoutSideNavigation
        topbar={
          <>
            <TopbarContainer
              desktopClassName={css.desktopTopbar}
              mobileClassName={css.mobileTopbar}
            />
            <UserNav
              currentPage="ManageAccountPage"
              showManageListingsLink={showManageListingsLink}
            />
          </>
        }
        sideNav={null}
        useAccountSettingsNav
        accountSettingsNavProps={accountSettingsNavProps}
        footer={<FooterContainer />}
        intl={intl}
      >
        <div className={css.content}>
          <H3 as="h1">
            <FormattedMessage id="ManageAccountPage.heading" />
          </H3>
          {hasUserTypeFields ? (
            <>
              <PrivateDetailsForm
                className={css.form}
                currentUser={currentUser}
                initialValues={{
                  ...initialValuesForUserFields(protectedData, 'protected', userType, userFields),
                  ...initialValuesForUserFields(privateData, 'private', userType, userFields),
                }}
                updateProfileError={updateProfileError}
                updateInProgress={updateProfileInProgress}
                onSubmit={values => handleFieldSubmit(values, userType)}
                marketplaceName={config.marketplaceName}
                userFields={nonPublicUserFields}
                userTypeConfig={userTypeConfig}
                intl={intl}
              />
              <hr className={css.accountPageDivider} />
            </>
          ) : null}

          {/* XOLOLO: perfil fiscal — siempre visible para todos los user types.
              Impacta cómo se calcula ISR 113-A y la retención por falta de RFC
              en TODOS los listings del seller. */}
          {user.id ? (
            <>
              <TaxProfileForm
                className={css.form}
                initialValues={taxProfileInitialValues}
                onSubmit={handleTaxProfileSubmit}
                updateInProgress={updateProfileInProgress}
                updateProfileError={updateProfileError}
                ready={!!taxProfile.declaredAt}
              />
              <hr className={css.accountPageDivider} />
              {sellerMode !== SELLER_MODES.CASUAL_RESELLER ? (
                <BillingSetupPanel
                  taxProfile={taxProfile}
                  onApplyCsf={handleApplyCsf}
                  applyInProgress={updateProfileInProgress}
                />
              ) : null}
            </>
          ) : null}

          {user.id ? (
            <H4 as="h3" className={css.deleteAccountSubtitle}>
              <FormattedMessage id="ManageAccountPage.deleteAccountSubtitle" />
            </H4>
          ) : null}
          {user.id ? (
            <DeleteAccountForm
              intl={intl}
              deleteAccountError={deleteAccountError}
              onSubmitDeleteAccount={handleDeleteSubmit}
              marketplaceName={config.marketplaceName}
              currentUser={currentUser}
              deleteAccountInProgress={deleteAccountInProgress}
              onResetPassword={onResetPassword}
              resetPasswordInProgress={resetPasswordInProgress}
              resetPasswordError={resetPasswordError}
            />
          ) : null}
        </div>
      </LayoutSideNavigation>
    </Page>
  );
};

const mapStateToProps = state => {
  // Topbar needs user info.
  const { currentUser } = state.user;
  const {
    deleteAccountError,
    deleteAccountInProgress,
    accountDeletionConfirmed,
    resetPasswordInProgress,
    resetPasswordError,
    updateProfileInProgress,
    updateProfileError,
  } = state.ManageAccountPage;
  return {
    deleteAccountError,
    deleteAccountInProgress,
    currentUser,
    accountDeletionConfirmed,
    scrollingDisabled: isScrollingDisabled(state),
    resetPasswordInProgress,
    resetPasswordError,
    updateProfileInProgress,
    updateProfileError,
  };
};

const mapDispatchToProps = dispatch => ({
  onSubmitDeleteAccount: values => dispatch(deleteAccount(values)),
  onResetPassword: values => dispatch(resetPassword(values)),
  onUpdateProfile: values => dispatch(updateProfile(values)),
});

const ManageAccountPage = compose(connect(mapStateToProps, mapDispatchToProps))(
  ManageAccountPageComponent
);

export default ManageAccountPage;
