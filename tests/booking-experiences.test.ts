import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookingExperiences } from "../src/app/book/BookingExperiences";
import {
  getBookingExperiences,
  toggleExperienceServices,
} from "../src/lib/booking/experiences";

const services = [
  { id: 1, nameEs: "Manicure Semi", nameEn: "Gel Manicure", price: 60000 },
  { id: 2, nameEs: "Pedicure Semi", nameEn: "Gel Pedicure", price: 60000 },
  {
    id: 3,
    nameEs: "Manicure Rubber Base",
    nameEn: "Rubber Base Manicure",
    price: 100000,
  },
  {
    id: 4,
    nameEs: "Manicure Tradicional",
    nameEn: "Classic Manicure",
    price: 50000,
  },
  {
    id: 5,
    nameEs: "Pedicure Tradicional",
    nameEn: "Classic Pedicure",
    price: 50000,
  },
  {
    id: 8,
    nameEs: "Manicure Masculino",
    nameEn: "Men’s Manicure",
    price: 50000,
  },
  {
    id: 9,
    nameEs: "Pedicure Masculino",
    nameEn: "Men’s Pedicure",
    price: 50000,
  },
  { id: 18, nameEs: "Pedicure Spa", nameEn: "Spa Pedicure", price: 120000 },
  { id: 99, nameEs: "Manicure Spa", nameEn: "Spa Manicure", price: 100000 },
].map((service) => ({
  ...service,
  category: "NAILS",
  active: true,
  estimatedDuration: 60,
}));

const assignments = services.map((service) => ({
  employeeId: 1,
  serviceId: service.id,
}));

test("resolves all five experiences at regular catalog prices", () => {
  const result = getBookingExperiences(services, assignments);
  assert.deepEqual(
    result.map(({ name, price, services }) => [
      name,
      price,
      services.map((service) => service.id),
    ]),
    [
      ["TEFF Classic", 100000, [4, 5]],
      ["TEFF Signature", 120000, [1, 2]],
      ["TEFF Gentleman", 100000, [8, 9]],
      ["TEFF Spa Experience", 220000, [99, 18]],
      ["TEFF Luxury", 220000, [3, 18]],
    ],
  );
  assert.equal(result[0].estimatedDuration, 120);
});

test("uses live catalog prices and durations rather than a fixed package price", () => {
  const changed = services.map((service) =>
    service.id === 1
      ? { ...service, price: 65000, estimatedDuration: 90 }
      : service,
  );
  const signature = getBookingExperiences(changed, assignments).find(
    (experience) => experience.id === "signature",
  );
  assert.equal(signature?.price, 125000);
  assert.equal(signature?.estimatedDuration, 150);
});

test("does not offer a package with a missing or inactive service", () => {
  const changed = services
    .filter((service) => service.id !== 99)
    .map((service) =>
      service.id === 18 ? { ...service, active: false } : service,
    );
  assert.deepEqual(
    getBookingExperiences(changed, assignments).map(
      (experience) => experience.id,
    ),
    ["classic", "signature", "gentleman"],
  );
});

test("does not offer an ambiguous Spa Manicure service", () => {
  const duplicate = { ...services[services.length - 1], id: 100 };
  assert.equal(
    getBookingExperiences([...services, duplicate], assignments).some(
      (experience) => experience.id === "spa",
    ),
    false,
  );
});

test("requires a jointly qualified bookable nail technician", () => {
  const splitAssignments = assignments.map((assignment) =>
    assignment.serviceId === 2 ? { ...assignment, employeeId: 2 } : assignment,
  );
  assert.equal(
    getBookingExperiences(services, splitAssignments).some(
      (experience) => experience.id === "signature",
    ),
    false,
  );
  assert.equal(getBookingExperiences(services, []).length, 0);
});

test("adds a combination without duplicating already selected services", () => {
  assert.deepEqual(toggleExperienceServices([], [1, 2]), [1, 2]);
  assert.deepEqual(toggleExperienceServices([1, 40], [1, 2]), [1, 40, 2]);
  assert.deepEqual(toggleExperienceServices([99, 18], [3, 18]), [99, 18, 3]);
});

test("removes a selected combination without removing unrelated services", () => {
  assert.deepEqual(toggleExperienceServices([1, 2, 40], [1, 2]), [40]);
  assert.deepEqual(toggleExperienceServices([1, 40], [1]), [40]);
});

test("renders the bilingual experience list with regular prices and selected state", () => {
  const experiences = getBookingExperiences(services, assignments);
  const props = {
    experiences,
    selectedServiceIds: [1, 2],
    onToggle: () => {},
    onBack: () => {},
  };
  const spanish = renderToStaticMarkup(
    createElement(BookingExperiences, {
      ...props,
      language: "es",
      rewardsAvailable: true,
    }),
  );
  assert.match(spanish, /Manicure Semi \+ Pedicure Semi/);
  assert.match(spanish, /120\.000 COP/);
  assert.match(spanish, /aria-pressed="true"/);
  assert.match(spanish, /Acumula sellos con tus compras elegibles/);
  const english = renderToStaticMarkup(
    createElement(BookingExperiences, {
      ...props,
      language: "en",
      rewardsAvailable: false,
    }),
  );
  assert.match(english, /Gel Manicure \+ Gel Pedicure/);
  assert.match(english, /Other services/);
  assert.doesNotMatch(english, /TEFF Rewards/);
});
