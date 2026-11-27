import Link from "next/link";

export default function EnglishRewardsTerms() {
  return (
    <>
      <div className="space-y-2 rounded-xl border border-[#D6DDCF] bg-white p-4 text-neutral-600">
        <p className="font-semibold text-[#254F3B]">Document under review</p>

        <p>
          Proposed terms for the launch of TEFF Rewards. Benefits will become
          available upon the program's official activation.
        </p>

        <p className="text-xs text-neutral-500">Test version: local-test-v1</p>
      </div>

      <section id="organizador">
        <h2>1. Program organizer</h2>

        <p>
          TEFF Rewards is a loyalty program administered by Allure Beauty Group
          S.A.S., operating as TEFF Beauty Salon, located at Cra. 43A #11-73, El
          Poblado, Medellín, Colombia.
        </p>

        <p>
          The program recognizes customer loyalty through digital stamps and
          rewards applicable to eligible services.
        </p>
      </section>

      <section id="inscripcion">
        <h2>2. Enrollment</h2>

        <p>
          Enrollment is free and voluntary. To participate, customers must
          register and verify their mobile number, accept these terms and
          authorize the processing of their personal data.
        </p>

        <p>
          Each customer may hold only one membership. Benefits are personal and
          non-transferable.
        </p>

        <p>
          Consent to receive advertising through WhatsApp is optional and is not
          a condition of participation.
        </p>
      </section>

      <section id="sellos">
        <h2>3. Earning stamps</h2>

        <p>
          Customers earn one digital stamp for each day on which they make an
          eligible purchase of services and add-ons totaling at least $60,000
          COP after applicable discounts.
        </p>

        <ul className="list-disc space-y-2 pl-5">
          <li>A maximum of one stamp per customer per day.</li>

          <li>
            Only completed purchases recorded in the customer's name qualify.
          </li>

          <li>
            Tips, retail products, gift cards and charges unrelated to eligible
            services do not generate stamps.
          </li>

          <li>
            Purchases using rewards may also earn stamps if the eligible amount
            after discounts meets the required minimum.
          </li>
        </ul>
      </section>

      <section id="bienvenida">
        <h2>4. Welcome reward</h2>

        <div className="rounded-xl bg-[#F0F2E9] p-5">
          <p className="font-serif text-4xl text-[#254F3B]">10% off</p>

          <ul className="mt-4 space-y-2">
            <li>Maximum discount: $20,000 COP.</li>

            <li>Minimum eligible purchase: $60,000 COP before the discount.</li>

            <li>Valid for 30 days from the date of enrollment.</li>

            <li>
              Available once to new customers who meet the eligibility
              requirements.
            </li>
          </ul>
        </div>

        <p>
          Eligibility is determined using the purchase history recorded by TEFF
          Beauty Salon. Creating a new membership does not automatically make an
          existing customer a new customer.
        </p>

        <p>
          The welcome reward must be redeemed on the customer's first service
          purchase at TEFF Beauty Salon, provided that the purchase meets the
          minimum purchase amount and all other promotional conditions.
        </p>

        <p>
          If the customer completes their first service purchase without
          redeeming the reward, even when the purchase amount is below the
          required minimum, the benefit cannot be redeemed on subsequent
          purchases.
        </p>

        <p>
          If inconsistencies exist in the customer's purchase history or
          identity, eligibility may remain subject to administrative review.
        </p>
      </section>

      <section id="fidelidad">
        <h2>5. Loyalty reward</h2>

        <div className="rounded-xl bg-[#F3EBDD] p-5">
          <p className="font-serif text-4xl text-[#806330]">5 stamps = 20%</p>

          <ul className="mt-4 space-y-2">
            <li>Maximum discount: $40,000 COP.</li>

            <li>Minimum eligible purchase: $60,000 COP before the discount.</li>

            <li>Valid for 60 days from the date the reward is generated.</li>
          </ul>
        </div>

        <p>
          Every five valid stamps generate a reward. Stamps used to generate a
          reward cannot be used again.
        </p>

        <p>
          Customers may continue earning stamps and additional rewards while
          previously earned rewards remain available.
        </p>
      </section>

      <section id="redencion">
        <h2>6. Redeeming rewards</h2>

        <ul className="list-disc space-y-2 pl-5">
          <li>A maximum of one reward per customer per day.</li>

          <li>
            Rewards cannot be combined with other discounts or promotions.
          </li>

          <li>
            The oldest available reward eligible for the purchase will be used
            first.
          </li>

          <li>Benefits apply to the value of eligible services and add-ons.</li>

          <li>
            Rewards cannot be exchanged for cash and do not generate a credit
            balance.
          </li>

          <li>Availability is confirmed at checkout.</li>
        </ul>
      </section>

      <section id="vigencia">
        <h2>7. Stamp validity</h2>

        <p>
          Available stamps remain valid for 365 days from the most recent
          recorded eligible purchase.
        </p>

        <p>
          Each new eligible purchase renews the inactivity period for available
          stamps. Rewards that have already been generated retain their own
          expiration dates.
        </p>

        <p>
          Expiration dates and times are calculated according to Colombian local
          time. Stamps and rewards become unavailable when their applicable
          validity periods expire.
        </p>

        <p>
          TEFF may generate digital card notifications regarding accumulated
          stamps, earned rewards and benefits approaching expiration.
        </p>

        <p>
          WhatsApp reminders are subject to the customer's voluntary consent and
          the availability of the communication channel.
        </p>

        <p>
          Reminders are provided for informational purposes. Their absence,
          delay or unread status does not automatically change expiration dates,
          without prejudice to consumer rights established by applicable law.
        </p>
      </section>

      <section id="devoluciones">
        <h2>8. Corrections and refunds</h2>

        <p>
          When a purchase is canceled, corrected or refunded, the associated
          stamps and rewards may be adjusted according to the final eligible
          transaction amount.
        </p>

        <p>
          If a refund affects a reward that has already been redeemed, TEFF will
          review the case individually and respect consumer rights established
          by applicable law.
        </p>
      </section>

      <section id="historico">
        <h2>9. Purchases before launch</h2>

        <p>
          As a special launch benefit, eligible purchases made during the 30
          calendar days preceding the official launch of TEFF Rewards may be
          recognized, excluding the launch date itself.
        </p>

        <p>
          Purchases must meet the minimum eligible amount of $60,000 COP after
          discounts and all other stamp accumulation requirements. A maximum of
          one stamp per customer per calendar day will be recognized.
        </p>

        <p>
          To receive stamps for previous purchases, customers must complete
          enrollment, verify their identity and accept the terms and personal
          data processing policy within 90 days of the official program launch
          time.
        </p>

        <p>
          Once this period expires, historical credits that have not been
          claimed through valid enrollment will no longer be available.
        </p>

        <p>
          Recognized historical stamps retain their original purchase dates.
          Rewards generated from these stamps remain valid for 60 days from
          issuance.
        </p>

        <p>
          Recognition is subject to verification of purchase records, correct
          customer attribution and review of possible cancellations, refunds or
          inconsistencies. Previous purchases are not automatically approved.
        </p>
      </section>

      <section id="seguridad">
        <h2>10. Security and appropriate use</h2>

        <p>
          Customers must protect their verification codes and keep their contact
          information up to date.
        </p>

        <p>
          Cases involving duplication, misuse or inconsistencies may be reviewed
          by management. Any restriction must be properly justified and respect
          the customer's rights.
        </p>
      </section>

      <section id="cambios">
        <h2>11. Changes and availability</h2>

        <p>
          TEFF may update the program conditions and communicate changes through
          its official channels before they take effect.
        </p>

        <p>
          Previously issued rewards retain their original conditions throughout
          their validity period, without prejudice to justified adjustments
          arising from refunds, errors or misuse.
        </p>

        <p>
          If the program is paused, no new benefits will be generated.
          Previously issued valid rewards may still be redeemed according to
          their original conditions.
        </p>
      </section>

      <section id="privacidad">
        <h2>12. Personal data processing</h2>

        <p>
          Personal data will be processed in accordance with Colombian Law 1581
          of 2012 and other applicable regulations. Please consult our{" "}
          <Link href="/privacidad" className="underline">
            personal data processing policy
          </Link>
          .
        </p>
      </section>

      <section id="contacto">
        <h2>13. Customer service</h2>

        <p>
          If you have questions about your stamps, rewards or membership, you
          may contact us:
        </p>

        <div className="space-y-3 rounded-xl border border-[#D6DDCF] bg-white p-5">
          <p className="font-medium">Allure Beauty Group S.A.S.</p>

          <p>TEFF Beauty Salon</p>

          <p>Cra. 43A #11-73, Medellín, Colombia</p>

          <p>
            <a
              href="mailto:med.allurebeautygroup@gmail.com"
              className="underline"
            >
              med.allurebeautygroup@gmail.com
            </a>
          </p>

          <p>
            <a href="tel:+573505894026" className="underline">
              +57 350 589 4026
            </a>
          </p>
        </div>
      </section>
    </>
  );
}
