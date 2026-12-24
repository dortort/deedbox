/** Invented documents as they look after reading, with the type a person would give each. */
export interface Sample {
  docType: string;
  /** Left out where the document alone does not tell. */
  pageType?: string;
  text: string;
}

export const SAMPLES: Sample[] = [
  // Family
  {
    docType: 'family.passport',
    pageType: 'family.person',
    text: `UTOPIA PASSPORT PASSEPORT
Type P  Code UTO  Passport No. L898902C3
Surname ERIKSSON  Given names ANNA MARIA
Nationality UTOPIAN  Date of birth 12 AUG 1974  Sex F
Date of issue 16 APR 2002  Date of expiry 15 APR 2012  Authority HMPO`,
  },
  {
    docType: 'family.birth-certificate',
    pageType: 'family.person',
    text: `STATE OF OREGON
CERTIFICATE OF LIVE BIRTH
Child's name Noah James Rivers  Sex Male  Time of birth 04:12
Facility Mercy Hospital, Portland, Multnomah County
Mother's maiden name Ann Lee  Father's name Sam Rivers
Local registrar's signature  Date filed June 9, 2019`,
  },
  {
    docType: 'family.birth-certificate',
    pageType: 'family.person',
    text: `Department of Health, Vital Records Section
This is a true copy of the record on file. Baby girl, 7 lbs 2 oz, born to
Maria and Peter Novak at St Mary's Maternity Hospital on 3 May 2021.
Registrar of births`,
  },
  {
    docType: 'family.national-id',
    pageType: 'family.person',
    text: `BUNDESREPUBLIK DEUTSCHLAND PERSONALAUSWEIS
IDENTITY CARD / CARTE D'IDENTITE
Name MUSTERMANN  Vornamen ERIKA  Geburtstag 12.08.1983
Staatsangehörigkeit DEUTSCH  Gültig bis 02.08.2031`,
  },
  {
    docType: 'family.driving-licence',
    pageType: 'family.person',
    text: `CALIFORNIA USA  DRIVER LICENSE
DL I1234562  CLASS C  END NONE  EXP 08/31/2029
LN RIVERS  FN SAM THOMAS  2570 24TH STREET SACRAMENTO CA
DOB 08/31/1984  RSTR NONE  DONOR  SEX M  HAIR BRN  EYES BRN  HGT 5'-10"`,
  },
  {
    docType: 'family.health-card',
    pageType: 'family.person',
    text: `EUROPEAN HEALTH INSURANCE CARD
3 Name NOVAK  4 Given names MARIA  5 Date of birth 17/02/1988
6 Personal identification number 880217  7 Institution 1234 - NHS
9 Expiry 30/11/2028`,
  },
  {
    docType: 'family.residence-permit',
    pageType: 'family.person',
    text: `BIOMETRIC IMMIGRATION DOCUMENT
Leave to remain. Settlement. Holder may take employment.
Name OKAFOR, CHIDI  Valid until 14 02 2029  Place of issue London
Remarks: no public funds`,
  },
  {
    docType: 'family.citizenship-certificate',
    pageType: 'family.person',
    text: `THE UNITED STATES OF AMERICA  No. 38472016
Be it known that, pursuant to an application filed with the Secretary of Homeland
Security, Elena Petrova, having taken the oath of allegiance in a ceremony at Boston,
is admitted as a citizen of the United States. Certificate of Naturalization`,
  },
  {
    docType: 'family.social-security-card',
    pageType: 'family.person',
    text: `SOCIAL SECURITY
078-05-1120
THIS NUMBER HAS BEEN ESTABLISHED FOR
HILDA SCHRADER
SIGNATURE
Do not laminate this card.`,
  },
  {
    docType: 'family.death-certificate',
    pageType: 'family.person',
    text: `CERTIFIED COPY OF AN ENTRY OF DEATH
Name and surname George Rivers  Occupation retired carpenter
Cause of death I(a) bronchopneumonia  Certified by Dr A. Shah MB BS
Informant Ann Rivers, daughter. Present at the death. Date of registration 9 January 2024`,
  },
  {
    docType: 'family.medical-record',
    pageType: 'family.person',
    text: `Lakeside Medical Group  Visit summary
Patient: Ann Rivers  Seen by Dr Lopez, cardiology
Blood pressure 128/82. ECG normal sinus rhythm. Continue atorvastatin 20 mg once a day.
Follow up in six months. Lab work ordered: lipid panel, HbA1c.`,
  },
  {
    docType: 'family.vaccination-record',
    pageType: 'family.person',
    text: `Noah Rivers  Immunizations given
MMR 1st 14/06/2020 lot K4472, 2nd 02/07/2023 lot M1190
DTaP-IPV 4th 02/07/2023  Influenza nasal 11/10/2024
Administered by nurse, left thigh. Next due: Tdap at age 11`,
  },
  {
    docType: 'family.education-record',
    pageType: 'family.person',
    text: `THE UNIVERSITY OF LEEDS
Upon the recommendation of the Senate it is certified that Ann Lee, having completed
the approved programme of study and passed the examinations, was admitted to the
Degree of Bachelor of Science with First Class Honours in Geography`,
  },
  {
    docType: 'family.education-record',
    pageType: 'family.person',
    text: `Hillcrest Elementary  Grade 4  Second term
Reading A-  Mathematics B+  Science A  Days absent 2
Teacher comments: Mia is a curious learner who takes part in class. Promoted to grade 5.`,
  },
  {
    docType: 'family.marriage-certificate',
    pageType: 'family.marriage',
    text: `This is to certify that Sam Thomas Rivers and Ann Lee were joined in holy matrimony
on the fourth day of June 2011 at Trinity Church, by the Reverend J. Smith,
in the presence of the undersigned witnesses`,
  },
  {
    docType: 'family.divorce-decree',
    pageType: 'family.marriage',
    text: `SUPERIOR COURT, COUNTY OF KING  No. 14-3-01182-7
In re the marriage of: Dana Cole, Petitioner, and Mark Cole, Respondent
FINAL DIVORCE ORDER. The marriage is dissolved. Parenting plan and child support
as set out in the attached orders.`,
  },
  {
    docType: 'family.pet-vaccination',
    pageType: 'family.pet',
    text: `Happy Paws Veterinary Clinic
RABIES VACCINATION CERTIFICATE  Tag 24-0917
Animal: Biscuit  Canine, Beagle, neutered male, 11 kg
Product Imrab 3TF  Vaccinated 04/12/2026  Revaccinate by 04/12/2029`,
  },
  {
    docType: 'family.pet-medical-record',
    pageType: 'family.pet',
    text: `Animal hospital invoice and notes for Luna, domestic shorthair cat, 4 years
Examination: dental tartar grade 2, gingivitis. Scale and polish under anaesthetic.
Meloxicam oral drops for 5 days. Recheck teeth and weight in one year.`,
  },
  // Finance
  {
    docType: 'finance.statement',
    pageType: 'finance.checking',
    text: `First Example Bank  Everyday Checking
Statement period December 1 - December 31, 2026
Beginning balance $4,201.77  Deposits and additions $6,100.00
ATM and debit card withdrawals $1,412.90  Ending balance $4,888.87`,
  },
  {
    docType: 'finance.statement',
    pageType: 'finance.credit-card',
    text: `Your card ending 4471  Closing date 01/14/2027
Previous balance 812.55  Payments and credits -812.55  Purchases 640.12
New balance $640.12  Minimum payment due $35.00 by 02/08/2027
Credit limit $12,000  Purchase APR 24.99%`,
  },
  {
    docType: 'finance.statement',
    pageType: 'finance.brokerage',
    text: `Investment account summary, fourth quarter
Total account value 184,220.10  Change this period +3.1%
Holdings: Total Stock Market ETF 420 shares; Intermediate Bond Fund 910 units
Dividends reinvested 611.08  Unrealised gain 38,102.44`,
  },
  {
    docType: 'finance.statement',
    pageType: 'finance.retirement',
    text: `401(k) RETIREMENT SAVINGS PLAN  Quarterly statement for participant Sam Rivers
Your contributions 4,875.00  Employer match 1,950.00  Vested balance 212,408.77
Target Date 2050 Fund 100%`,
  },
  {
    docType: 'finance.account-opening',
    text: `Thank you for choosing Harbour Building Society. Your new Easy Access Saver is
now open. Your account number and sort code are shown below. Please read the terms of
the account and keep this confirmation in a safe place. You can pay in from 1 pound.`,
  },
  {
    docType: 'finance.trade-confirmation',
    pageType: 'finance.brokerage',
    text: `WE HAVE BOUGHT FOR YOUR ACCOUNT
Trade date 03/14/2027  Settlement date 03/16/2027
200 shares ACME CORP COM at 41.2500  Principal 8,250.00  Commission 0.00
Net amount 8,250.00  Order type limit`,
  },
  {
    docType: 'finance.crypto-record',
    pageType: 'finance.crypto',
    text: `Transaction export  2027
Buy 0.0512 BTC  fee 0.00001 BTC  Received 1.4 ETH from 0x71C7656EC7ab88b098defB751B7401B5f6d8976F
Staking reward 0.0031 ETH  Withdrawal to hardware wallet confirmed, 12 blocks`,
  },
  {
    docType: 'finance.loan-statement',
    pageType: 'finance.mortgage',
    text: `Home loan monthly statement  Loan 0091234567
Property 12 Elm Street  Outstanding principal $212,440.18  Interest rate 3.250%
Escrow balance $1,904.11  Principal and interest $1,104.22
Regular monthly payment $1,512.09 due 02/01/2027`,
  },
  {
    docType: 'finance.loan-agreement',
    pageType: 'finance.auto-loan',
    text: `Retail instalment contract. You, the Buyer, agree to buy the vehicle on credit.
Amount financed 21,400.00  Finance charge 2,310.40  Annual percentage rate 4.9%
60 monthly payments of 395.17. We keep a security interest in the car until you have paid.`,
  },
  {
    docType: 'finance.payoff-letter',
    pageType: 'finance.auto-loan',
    text: `Congratulations, your car loan has been paid off. The account was closed on
12 March 2027 and the balance is zero. We have released our lien and will send the title
to you within 15 business days. Please keep this letter for your records.`,
  },
  {
    docType: 'finance.beneficiary-form',
    pageType: 'finance.retirement',
    text: `Tell us who should receive your pension pot if you die before you take it.
Name of person nominated, relationship to you, share in percent. The trustees will take
your wishes into account but are not bound by them. Member signature and date.`,
  },
  {
    docType: 'finance.certificate',
    pageType: 'finance.other-asset',
    text: `UNITED STATES SAVINGS BOND  SERIES EE
ONE HUNDRED DOLLARS  Issue date 06 1998
To Ann Lee or Sam Rivers  Serial number C-000112233-EE
Interest ceases 30 years from issue date`,
  },
  // Insurance
  {
    docType: 'insurance.declarations',
    pageType: 'insurance.vehicle',
    text: `ACME MUTUAL  PERSONAL AUTO POLICY DECLARATIONS
Policy number 44-1182-77  Policy period 01/04/2027 to 07/04/2027
Named insured Sam Rivers  2019 TOYOTA RAV4  VIN 2T3W1RFV8KW012345
Bodily injury liability $100,000/$300,000  Collision deductible $500  Total premium $612.40`,
  },
  {
    docType: 'insurance.renewal',
    pageType: 'insurance.vehicle',
    text: `Your car insurance is due for renewal
Dear Sam, your cover ends on 31 March 2027. Good news: you do not need to do anything.
We will renew your policy automatically. Your price for the next 12 months is 486.20.
Vehicle: Honda Civic, AB12 CDE. No claims discount 9 years.`,
  },
  {
    docType: 'insurance.declarations',
    pageType: 'insurance.home',
    text: `Homeowners coverage summary for 12 Elm Street
Coverage A Dwelling $410,000  Coverage B Other structures $41,000
Coverage C Personal property $205,000  Coverage D Loss of use $82,000
Wind and hail deductible 2%  Annual premium $1,388  Mortgagee First Example Bank`,
  },
  {
    docType: 'insurance.policy',
    pageType: 'insurance.home',
    text: `Buildings and contents. This booklet sets out what is covered and what is not.
Section 1: loss or damage to your home caused by fire, storm, flood or escape of water.
We will not pay for wear and tear, damp, or damage caused by pets. General exclusions
apply to the whole policy. How to make a claim: page 34.`,
  },
  {
    docType: 'insurance.policy',
    pageType: 'insurance.life',
    text: `Twenty year level term life insurance. Insured: Ann Rivers. Face amount 500,000.
We will pay the death benefit to the beneficiary on receiving due proof of the death of
the insured while this policy is in force. Suicide exclusion. Incontestability.`,
  },
  {
    docType: 'insurance.card',
    pageType: 'insurance.health',
    text: `Subscriber SAM RIVERS  ID XEH123456789  Group 00771
RxBIN 004336  RxPCN ADV  Plan PPO
Office visit $25  Specialist $50  Emergency room $250
Customer service on the back of this card`,
  },
  {
    docType: 'insurance.explanation-of-benefits',
    pageType: 'insurance.health',
    text: `THIS IS NOT A BILL
Claim 2027-118822  Provider City Orthopedics  Service date 01/09/2027
Amount billed $240.00  Plan discount $58.00  Plan paid $152.00  You may owe $30.00
Applied to your deductible $0.00`,
  },
  {
    docType: 'insurance.bill',
    text: `Payment reminder for your policy 7719-220. Instalment 3 of 4.
Premium of 162.40 is due on 15 May 2027. If we do not receive it your cover may lapse.
Pay online, by phone or with the slip below.`,
  },
  {
    docType: 'insurance.claim',
    pageType: 'insurance.vehicle',
    text: `We are sorry to hear about your accident. Your reference is CLM-90881.
Our adjuster will inspect the damage to your car on Monday at Mill Road Garage.
Please send photos of both vehicles, the police report and the other driver's details.`,
  },
  {
    docType: 'insurance.policy',
    pageType: 'insurance.travel',
    text: `Annual multi-trip travel insurance. Emergency medical expenses abroad up to 10 million.
Cancellation and curtailment, lost baggage, delayed departure, missed connection.
Call the 24-hour assistance line before you go to a hospital. Winter sports not included.`,
  },
  // Property
  {
    docType: 'property.deed',
    pageType: 'property.real-estate',
    text: `GRANT DEED  Recording requested by First Title Company
For a valuable consideration, John Hart hereby grants to Sam Rivers and Ann Rivers,
husband and wife as joint tenants, the real property in the City of Salem described as
Lot 14, Block 2 of Maple Grove, as per map recorded in book 41 of maps`,
  },
  {
    docType: 'property.lease',
    pageType: 'property.real-estate',
    text: `ASSURED SHORTHOLD TENANCY  between Mrs P. Grant (the Landlord) and Mia Rivers (the Tenant)
Premises: Flat 3, 18 Mill Lane. Rent 950 a month in advance on the first.
Deposit 1,090 held in a protection scheme. Fixed term of twelve months.`,
  },
  {
    docType: 'property.purchase-contract',
    pageType: 'property.real-estate',
    text: `Residential real estate. The Seller agrees to sell and the Buyer agrees to buy
12 Elm Street for 410,000. Earnest money 8,000 in escrow. Closing on or before June 30.
Contingent on financing and a satisfactory inspection. Fixtures included: range, dishwasher.`,
  },
  {
    docType: 'property.tax-bill',
    pageType: 'property.real-estate',
    text: `COUNTY TREASURER  Secured real property taxes 2026-2027
Parcel 114-22-010  Land 120,000  Improvements 265,000  Homeowner exemption -7,000
First instalment due November 1, delinquent December 10  2,204.18`,
  },
  {
    docType: 'property.utility-bill',
    pageType: 'property.real-estate',
    text: `City Power & Light  Service address 12 Elm Street  Account 5567-221
Meter read 48211 on Jan 2  Previous 47599  Usage 612 kWh in 30 days
Current electric charges $98.14  Please pay by January 24`,
  },
  {
    docType: 'property.building-inspection',
    pageType: 'property.real-estate',
    text: `Inspection of the dwelling at 12 Elm Street for the prospective buyer
Roof covering: asphalt shingle, moderate granule loss. Furnace 14 years old, serviceable.
Crawl space: vapor barrier torn. Recommend evaluation by a licensed electrician of the panel.`,
  },
  {
    docType: 'property.vehicle-registration',
    pageType: 'property.vehicle',
    text: `DEPARTMENT OF MOTOR VEHICLES  REGISTRATION CARD
Valid from 03/01/2026 to 03/01/2027  Plate 8ABC123  VIN 1HGCM82633A004352
Make HOND  Body 4D  Registered owner RIVERS SAM  Fees paid $289`,
  },
  {
    docType: 'property.vehicle-inspection',
    pageType: 'property.vehicle',
    text: `MOT  Pass  Registration AB12 CDE  Honda Civic  Mileage 61,204
Date of test 3 March 2027  Expires 2 March 2028
Advisory: nearside front tyre worn close to the legal limit (5.2.3 (e))`,
  },
  {
    docType: 'property.vehicle-service',
    pageType: 'property.vehicle',
    text: `Mill Road Garage  Job 7731  Honda Civic 61,204 miles
Engine oil and filter changed, brake fluid replaced, tyres rotated, 4 spark plugs
Labour 2.5 h  180.00  Parts 142.60  Next service at 71,000 miles or 12 months`,
  },
  {
    docType: 'property.receipt',
    pageType: 'property.valuable',
    text: `Thank you for shopping with us!  Order 118-2204719
1 x 55 inch OLED television 1,199.00  Delivery free  VAT 199.83
Total paid by card ending 4471  1,199.00  Returns within 30 days with this slip`,
  },
  {
    docType: 'property.warranty',
    text: `ONE YEAR LIMITED WARRANTY for your dishwasher, model DW80
If the appliance fails because of a defect in materials or workmanship within one year of
purchase we will repair or replace it free of charge. Keep your sales slip. Serial 0AB12.`,
  },
  {
    docType: 'property.appraisal',
    pageType: 'property.valuable',
    text: `Statement of value for insurance purposes
Lady's platinum ring set with one round brilliant diamond, 1.02 ct, colour F, clarity VS1.
Retail replacement value 9,800. Examined by J. Stone, graduate gemologist.`,
  },
  {
    docType: 'property.domain-registration',
    pageType: 'property.domain',
    text: `Your domain riversfamily.example has been registered for 2 years.
It expires on 14 September 2028. Auto-renew is on. Nameservers ns1.example.net,
ns2.example.net. Please confirm the registrant's email address within 15 days.`,
  },
  // Legal
  {
    docType: 'legal.will-document',
    pageType: 'legal.will',
    text: `I, George Rivers, being of sound mind, revoke all earlier wills. I appoint my daughter
Ann as executor. I give my house to my wife for life and the rest of my estate to my
children in equal shares. Signed by the testator in our presence and by us in his.`,
  },
  {
    docType: 'legal.trust-document',
    pageType: 'legal.trust',
    text: `THE RIVERS FAMILY 2019 REVOCABLE LIVING TRUST
Sam Rivers and Ann Rivers, as grantors, transfer the property in Schedule A to themselves
as trustees. On the death of both grantors the successor trustee shall distribute the trust
estate to the children.`,
  },
  {
    docType: 'legal.power-of-attorney-document',
    pageType: 'legal.power-of-attorney',
    text: `I appoint John Lee as my agent to act for me and in my name in banking, real estate,
tax and insurance matters. This power is durable and is not affected by my later
incapacity. Notary public. My commission expires`,
  },
  {
    docType: 'legal.health-directive-document',
    pageType: 'legal.health-directive',
    text: `If I am unconscious and two doctors agree that I will not recover, I do not want a
ventilator or a feeding tube. Keep me comfortable. My agent for medical decisions is
Ann Rivers. I wish to donate my organs.`,
  },
  {
    docType: 'legal.contract',
    pageType: 'legal.agreement',
    text: `This Agreement is entered into between Rivers Family and Oak & Sons Joinery.
The parties agree as follows. Neither party may assign its rights. This Agreement is
governed by the laws of England. Entire agreement. Severability. Notices.`,
  },
  {
    docType: 'legal.court-order',
    pageType: 'legal.agreement',
    text: `IN THE DISTRICT COURT  Case 27-CV-1182  Plaintiff Hart v. Defendant Rivers
Upon the motion of the plaintiff and for good cause shown, IT IS HEREBY ORDERED that the
defendant shall pay 1,250 within thirty days. So ordered, Judge M. Ortiz`,
  },
  // Taxes
  {
    docType: 'taxes.wage-statement',
    pageType: 'taxes.year',
    text: `a Employee's social security number  b Employer identification number (EIN)
1 Wages, tips, other compensation 84,112.00  2 Federal income tax withheld 12,804.55
3 Social security wages 84,112.00  17 State income tax 4,120.10
Form W-2  2026  Copy B, to be filed with employee's federal return`,
  },
  {
    docType: 'taxes.return',
    pageType: 'taxes.year',
    text: `U.S. Individual Income Tax Return 2026  Married filing jointly
Dependents Noah Rivers, Mia Rivers  Standard deduction
Adjusted gross income 128,440  Total tax 14,020  Amount you overpaid 1,204
Under penalties of perjury I declare that I have examined this return`,
  },
  {
    docType: 'taxes.assessment',
    pageType: 'taxes.year',
    text: `Einkommensteuerbescheid / Income tax notice for 2026
We have assessed your return. Tax due under the assessment 11,204.00, already withheld
11,980.00. A refund of 776.00 will be paid to your account. You can object within one month.`,
  },
  {
    docType: 'taxes.income-statement',
    pageType: 'taxes.year',
    text: `Form 1099-DIV  Dividends and distributions  Calendar year 2026
1a Total ordinary dividends 1,204.55  1b Qualified dividends 990.10
2a Total capital gain distributions 310.00  Payer First Example Brokerage`,
  },
  {
    docType: 'taxes.donation',
    pageType: 'taxes.year',
    text: `Thank you, Ann! Your gift of 250 to the River Trust on 2 December 2026 helps to
restore wetlands. No goods or services were given in return. We are a registered non-profit
and your contribution may be deducted from your taxable income. Keep this for your taxes.`,
  },
  // Employment
  {
    docType: 'employment.contract',
    pageType: 'employment.employer',
    text: `Statement of main terms of employment between Northwind Ltd and Mia Rivers
Job title: junior designer. Normal hours 37.5 a week. Salary 31,000 a year paid monthly.
Holiday 25 days. Either side must give one month's notice. Probation six months.`,
  },
  {
    docType: 'employment.offer',
    pageType: 'employment.employer',
    text: `Dear Mia, we are delighted to invite you to join our team as a junior designer.
Your annual base compensation will be 31,000 and you will report to the head of design.
Please sign and return this letter by Friday to accept. Your first day is 1 June.`,
  },
  {
    docType: 'employment.payslip',
    pageType: 'employment.employer',
    text: `Northwind Ltd  Employee 00412 Mia Rivers  Pay date 28/02/2027  Tax code 1257L
Basic pay 2,583.33  Overtime 120.00  Income tax -331.20  National Insurance -132.40
Pension -129.17  NET PAY 2,110.56  Year to date gross 28,416.63`,
  },
  {
    docType: 'employment.share-award',
    pageType: 'employment.employer',
    text: `Notice of grant. You have been awarded 400 RSUs of common stock.
25% vest on the first anniversary of the grant date and the rest in twelve equal
quarterly parts, as long as you stay with the company.`,
  },
  {
    docType: 'employment.review',
    pageType: 'employment.employer',
    text: `Annual appraisal 2026  Mia Rivers  Manager J. Brandt
Overall: exceeds expectations. Strengths: clear visual language, works well with engineers.
Goals for next year: lead one project from start to finish, present to clients.`,
  },
  // Business
  {
    docType: 'business.formation',
    pageType: 'business.company',
    text: `STATE OF DELAWARE  SECRETARY OF STATE  DIVISION OF CORPORATIONS  FILED 09:12 AM
Certificate of formation of Rivers Consulting LLC. First: the name of the limited liability
company. Second: the address of its registered office and the name of its registered agent.`,
  },
  {
    docType: 'business.owners-agreement',
    pageType: 'business.company',
    text: `The Members of Rivers Consulting LLC agree: each Member holds the percentage interest
set out in Exhibit A. Profits and losses are allocated in proportion. Decisions need a
majority of the interests. A Member may transfer an interest only with consent.`,
  },
  {
    docType: 'business.tax-id-letter',
    pageType: 'business.company',
    text: `We assigned you Employer Identification Number 12-3456789. This EIN will identify you,
your business accounts, tax returns and documents, even if you have no employees.
Keep this notice CP 575 in your permanent records. RIVERS CONSULTING LLC`,
  },
  {
    docType: 'business.accounts',
    pageType: 'business.company',
    text: `Rivers Consulting LLC  Year ended 31 December 2026
Turnover 212,400  Cost of sales -61,200  Gross profit 151,200  Administrative expenses -88,010
Fixed assets 14,300  Debtors 22,140  Creditors falling due within one year -9,870`,
  },
  // Passwords
  {
    docType: 'passwords.recovery-codes',
    pageType: 'passwords.login',
    text: `Keep these somewhere safe. If you lose your phone, each code can be used once to sign in.
4821 9930   7712 0045   3391 8827   6604 1175   2280 9914
Generated for sam.rivers@example.com. New codes replace the old ones.`,
  },
  {
    docType: 'passwords.pin-letter',
    pageType: 'passwords.pin',
    text: `Peel back the panel to see your PIN. Memorise it and destroy this letter.
Never write it down or tell anyone, not even the bank. You can change it at any
cash machine. Your new card will arrive separately.`,
  },
  // Contacts
  {
    docType: 'contacts.business-card',
    text: `Jane Stone  Senior Partner
Stone & Webb Architects
m +44 7700 900123  t +44 20 7946 0000  jane@stonewebb.example
4 Dock Street, London E1`,
  },
  {
    docType: 'contacts.bill',
    pageType: 'contacts.company',
    text: `Fast Fiber  Internet 500 Mbps and home phone
Billing period 1 to 31 January  Customer 100-22-918
Monthly service 59.99  Router rental 5.00  Taxes and fees 4.80
Amount due 69.79  Paid by direct debit on 12 February`,
  },
  {
    docType: 'contacts.service-agreement',
    pageType: 'contacts.company',
    text: `Alarm monitoring. You ask us to monitor the system at your address for 36 months.
The monthly fee is 34.99. You may cancel with 30 days' notice after the first term.
We may raise the fee once a year. Service calls are charged separately.`,
  },
  // Family Resources
  {
    docType: 'resources.letter-document',
    pageType: 'resources.letter',
    text: `My darling Mia, if you are reading this I am no longer with you. Do not be sad for
long. Remember the summer at the lake and how you taught me to swim again. Look after your
brother. I have loved you every single day. Dad`,
  },
  {
    docType: 'resources.instructions-document',
    pageType: 'resources.instructions',
    text: `If something happens to us: 1. Call Aunt Ruth, she has a key. 2. The dog needs food twice
a day. 3. The boiler switch is behind the kitchen door. 4. School pick-up is at 3:15.
5. The binder with all papers is in the study, second shelf.`,
  },
  {
    docType: 'resources.funeral-plan',
    pageType: 'resources.funeral-wishes',
    text: `Prepaid plan 88120. The funeral director will provide a coffin, a hearse and one
limousine, and will meet the fees for the cremation and the minister. The plan holder is
George Rivers. The price is guaranteed whenever the funeral takes place.`,
  },
  {
    docType: 'resources.eulogy-document',
    pageType: 'resources.eulogy',
    text: `We have come together today to say goodbye to George, a father, a grandfather and the
best carpenter in the valley. He would have laughed at all of us in our good shoes.
Let me tell you about the day he built the boat.`,
  },
  {
    docType: 'resources.family-history',
    text: `The Rivers family since 1840. Thomas Rivers (1840-1911), miller, married Hannah Boyd.
Their son Edward emigrated in 1889 and had six children. The surname appears as Ryvers in
the parish records. See the photographs and the chart on the last page.`,
  },
];
